// api/auth/password-reset.ts
// POST { email } — pede a redefinição de senha.
//
// Por que existe: o fluxo antigo usava sb.auth.resetPasswordForEmail no
// navegador, que sai pelo SMTP padrão do Supabase (limite baixo de envios e
// alta chance de cair em spam) — membros pediam o link e ele nunca chegava.
// Aqui o link de recuperação é gerado no servidor (admin.generateLink, que
// NÃO envia e-mail) e quem envia é o Resend, pelo domínio do Ministral.
// O e-mail leva /redefinir-senha?token_hash=... (hashed_token), NÃO o
// action_link do Supabase: o action_link faz GET em /auth/v1/verify e
// consome o token de uso único antes de o app abrir — scanner de e-mail/
// prefetch queimava o link e, com outra sessão viva no navegador, o app
// entrava na conta antiga; na segunda abertura, "link expirado" (falha
// real do teste de 22/12). Com token_hash, o token só é consumido quando
// o app chama verifyOtp via POST, já na tela de nova senha.
//
// Segurança:
// - Nunca envia senha em texto puro: só o link de redefinição do Supabase.
// - Resposta sempre genérica (anti-enumeração): conta existente, inexistente
//   e rate limit recebem exatamente a mesma resposta. O link nunca volta
//   na resposta HTTP.
// - O link sai sempre da origem do app (https://ministral.app, ou
//   AUTH_APP_ORIGIN https válido): APP_ORIGIN/APP_DOMAIN genéricos são
//   ignorados aqui — em produção o APP_ORIGIN é o da página de vendas e
//   o link caiu em vendas.ministral.app, sem tela de nova senha (22/12).
//   O header Origin da requisição também nunca é usado.
// - Rate limit best-effort em memória por e-mail+IP (instância quente da
//   Vercel). Não substitui um limitador distribuído, mas corta abuso óbvio.
// - Logs sem e-mail completo, sem link e sem segredo.

import { createClient } from '@supabase/supabase-js';
import { getEmailConfig, sendEmail, type SendEmailInput } from '../../services/email/resend.js';
import {
  PASSWORD_RESET_PATH,
  buildPasswordResetLink,
  isValidEmail,
  normalizeEmail,
  resolvePasswordRecoveryOrigin,
} from '../../utils/passwordRecovery.js';

export const GENERIC_RESPONSE_MESSAGE =
  'Se houver uma conta com esse e-mail, enviamos um link para redefinir a senha. Verifique sua caixa de entrada e também a caixa de spam.';

const CONFIG_ERROR_MESSAGE =
  'O serviço de redefinição de senha está temporariamente indisponível. Tente novamente em instantes.';

const RATE_LIMIT_MAX_REQUESTS = 3;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_KEYS = 5000;

export interface PasswordResetConfig {
  supabaseUrl: string;
  serviceRoleKey: string;
  resendApiKey: string;
  /**
   * Override opcional da origem do link (AUTH_APP_ORIGIN). Vazio/inválido
   * cai na origem canônica https://ministral.app. APP_ORIGIN não entra.
   */
  authAppOrigin: string;
}

export interface PasswordResetDeps {
  getConfig: () => PasswordResetConfig;
  generateRecoveryLink: (input: {
    email: string;
    redirectTo: string;
    config: PasswordResetConfig;
  }) => Promise<{
    actionLink: string | null;
    hashedToken: string | null;
    errorMessage: string | null;
  }>;
  sendEmail: (input: SendEmailInput) => Promise<{ error: { message: string } | null }>;
  now?: () => number;
  logError?: (message: string) => void;
}

function cleanEnv(value: string | undefined): string {
  return (value || '').trim().replace(/^["']|["']$/g, '');
}

export function readConfigFromEnv(): PasswordResetConfig {
  const emailConfig = getEmailConfig();
  return {
    supabaseUrl: cleanEnv(
      process.env.SUPABASE_URL ||
        process.env.VITE_SUPABASE_URL ||
        process.env.NEXT_PUBLIC_SUPABASE_URL,
    ),
    serviceRoleKey: cleanEnv(
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY,
    ),
    resendApiKey: emailConfig.apiKey,
    // Só AUTH_APP_ORIGIN pode trocar a origem do link. O APP_ORIGIN do
    // getEmailConfig é ignorado de propósito: em produção ele aponta
    // para vendas.ministral.app e o link de recuperação caiu na página
    // de vendas (22/12). Sem AUTH_APP_ORIGIN válido, vale o canônico
    // https://ministral.app (resolvePasswordRecoveryOrigin).
    authAppOrigin: cleanEnv(process.env.AUTH_APP_ORIGIN),
  };
}

async function generateRecoveryLinkWithSupabase(input: {
  email: string;
  redirectTo: string;
  config: PasswordResetConfig;
}): Promise<{
  actionLink: string | null;
  hashedToken: string | null;
  errorMessage: string | null;
}> {
  const supabaseAdmin = createClient(input.config.supabaseUrl, input.config.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabaseAdmin.auth.admin.generateLink({
    type: 'recovery',
    email: input.email,
    options: { redirectTo: input.redirectTo },
  });
  if (error) {
    return { actionLink: null, hashedToken: null, errorMessage: error.message };
  }
  return {
    actionLink: data?.properties?.action_link || null,
    hashedToken: data?.properties?.hashed_token || null,
    errorMessage: null,
  };
}

/** a***@dominio.com — o bastante para depurar, sem expor o e-mail inteiro. */
function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  return `${(local || '').slice(0, 1)}***@${domain}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildPasswordResetEmail(actionLink: string): {
  subject: string;
  html: string;
  text: string;
} {
  const safeLink = escapeHtml(actionLink);
  const subject = 'Redefina sua senha do Ministral';
  const text = [
    'Olá!',
    '',
    'Recebemos um pedido para redefinir a senha da sua conta no Ministral.',
    'Para criar uma nova senha, abra o link abaixo:',
    '',
    actionLink,
    '',
    'O link é válido por tempo limitado e só pode ser usado uma vez. Se ele expirar, peça um novo em "Esqueci minha senha" na tela de login.',
    '',
    'Se não foi você que pediu, ignore este e-mail: sua senha continua a mesma.',
    '',
    'Equipe Ministral',
  ].join('\n');

  const html = `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;padding:0;background-color:#0b1226;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#0b1226;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background-color:#111a33;border:1px solid #26335c;border-radius:20px;padding:36px 32px;">
            <tr>
              <td style="color:#d4af37;font-size:12px;font-weight:bold;letter-spacing:3px;text-transform:uppercase;">Ministral</td>
            </tr>
            <tr>
              <td style="color:#ffffff;font-size:26px;font-weight:bold;padding-top:14px;">Redefina sua senha</td>
            </tr>
            <tr>
              <td style="color:#c3cbdf;font-size:15px;line-height:1.6;padding-top:14px;">
                Olá! Recebemos um pedido para redefinir a senha da sua conta no Ministral.
                Toque no botão abaixo para criar uma nova senha.
              </td>
            </tr>
            <tr>
              <td style="padding-top:26px;">
                <a href="${safeLink}" style="display:inline-block;background-color:#d4af37;color:#0b1226;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 28px;border-radius:12px;">Criar nova senha</a>
              </td>
            </tr>
            <tr>
              <td style="color:#8b96b5;font-size:13px;line-height:1.6;padding-top:22px;">
                O link é válido por tempo limitado e só pode ser usado uma vez.
                Se ele expirar, peça um novo em &quot;Esqueci minha senha&quot; na tela de login.
              </td>
            </tr>
            <tr>
              <td style="color:#8b96b5;font-size:13px;line-height:1.6;padding-top:12px;">
                Se não foi você que pediu, ignore este e-mail: sua senha continua a mesma.
              </td>
            </tr>
            <tr>
              <td style="color:#5f6c8f;font-size:12px;padding-top:26px;border-top:1px solid #26335c;">
                Se o botão não funcionar, copie e cole este endereço no navegador:<br />
                <span style="word-break:break-all;">${safeLink}</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, html, text };
}

function getClientIp(req: any): string {
  const forwarded = String(req?.headers?.['x-forwarded-for'] || '');
  const firstForwarded = forwarded.split(',')[0]?.trim();
  if (firstForwarded) return firstForwarded;
  const realIp = String(req?.headers?.['x-real-ip'] || '').trim();
  if (realIp) return realIp;
  return String(req?.socket?.remoteAddress || 'sem-ip');
}

function parseBody(req: any): Record<string, unknown> {
  const body = req?.body;
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body) as unknown;
      return parsed && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return typeof body === 'object' ? (body as Record<string, unknown>) : {};
}

export function createPasswordResetHandler(deps: PasswordResetDeps) {
  const now = deps.now || (() => Date.now());
  const logError =
    deps.logError || ((message: string) => console.error(`[api/auth/password-reset] ${message}`));
  // Chave: e-mail normalizado + IP. Valor: timestamps dentro da janela.
  const attempts = new Map<string, number[]>();

  function isRateLimited(key: string): boolean {
    const current = now();
    const recent = (attempts.get(key) || []).filter(
      (ts) => current - ts < RATE_LIMIT_WINDOW_MS,
    );
    if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
      attempts.set(key, recent);
      return true;
    }
    recent.push(current);
    attempts.set(key, recent);
    if (attempts.size > RATE_LIMIT_MAX_KEYS) {
      // Limpeza oportunista: fora da janela sai; se ainda assim estiver
      // cheio, descarta as chaves mais antigas (best-effort).
      for (const [k, timestamps] of attempts) {
        if (timestamps.every((ts) => current - ts >= RATE_LIMIT_WINDOW_MS)) {
          attempts.delete(k);
        }
      }
      while (attempts.size > RATE_LIMIT_MAX_KEYS) {
        const oldest = attempts.keys().next().value as string | undefined;
        if (!oldest) break;
        attempts.delete(oldest);
      }
    }
    return false;
  }

  return async function handler(req: any, res: any) {
    if (req.method === 'OPTIONS') {
      return res.status(200).end();
    }
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Método não permitido.' });
    }

    const email = normalizeEmail(String(parseBody(req).email || ''));
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Informe um e-mail válido.' });
    }

    // Pré-checagem de configuração: se o servidor não está pronto, todo
    // mundo recebe o mesmo 503 genérico (não depende de a conta existir).
    const config = deps.getConfig();
    if (!config.supabaseUrl || !config.serviceRoleKey || !config.resendApiKey) {
      logError('Configuração incompleta no servidor (Supabase/Resend).');
      return res.status(503).json({ error: CONFIG_ERROR_MESSAGE });
    }

    const genericOk = () => res.status(200).json({ message: GENERIC_RESPONSE_MESSAGE });

    if (isRateLimited(`${email}|${getClientIp(req)}`)) {
      logError(`Rate limit atingido para ${maskEmail(email)}.`);
      return genericOk();
    }

    // Origem do link resolvida aqui: canônica do app, salvo override
    // AUTH_APP_ORIGIN https válido. APP_ORIGIN (vendas) nunca vaza.
    const recoveryOrigin = resolvePasswordRecoveryOrigin({
      authAppOrigin: config.authAppOrigin,
    });

    try {
      const { actionLink, hashedToken, errorMessage } = await deps.generateRecoveryLink({
        email,
        // Só importa para o fallback legado (action_link); o link novo é
        // montado aqui e não depende da allowlist de redirect do Supabase.
        // Mesmo no fallback, o redirect volta para o app, não para vendas.
        redirectTo: `${recoveryOrigin}${PASSWORD_RESET_PATH}`,
        config,
      });

      const resetLink = hashedToken
        ? buildPasswordResetLink(recoveryOrigin, hashedToken)
        : actionLink;
      if (resetLink && !hashedToken) {
        logError(
          `hashed_token ausente para ${maskEmail(email)}; usando action_link legado.`,
        );
      }

      if (!resetLink) {
        // Usuário inexistente cai aqui (o Supabase retorna erro). A resposta
        // continua genérica para não revelar se a conta existe.
        logError(
          `Link de recuperação não gerado para ${maskEmail(email)}: ${errorMessage || 'sem link'}`,
        );
        return genericOk();
      }

      const { subject, html, text } = buildPasswordResetEmail(resetLink);
      const result = await deps.sendEmail({ to: email, subject, html, text });
      if (result.error) {
        logError(
          `Falha ao enviar e-mail de recuperação para ${maskEmail(email)}: ${result.error.message}`,
        );
      }
      return genericOk();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'erro desconhecido';
      logError(`Erro inesperado para ${maskEmail(email)}: ${message}`);
      return genericOk();
    }
  };
}

export default createPasswordResetHandler({
  getConfig: readConfigFromEnv,
  generateRecoveryLink: generateRecoveryLinkWithSupabase,
  sendEmail,
});
