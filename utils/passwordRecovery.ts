// utils/passwordRecovery.ts
// Regras compartilhadas do fluxo de redefinição de senha (cliente e servidor).
// A política abaixo espelha a configurada no Supabase Auth do Ministral:
// mínimo de 6 caracteres, com letra minúscula, letra maiúscula e número.
// Se a política mudar no painel do Supabase, atualize aqui também —
// é este arquivo que alimenta o checklist da tela de nova senha.

export const PASSWORD_MIN_LENGTH = 6;

/** Flag (sessionStorage) que mantém a tela de nova senha aberta em reload. */
export const PASSWORD_RECOVERY_FLAG_KEY = 'ministral:password-recovery';

/** Rota direta da tela de nova senha (link do e-mail aponta para cá). */
export const PASSWORD_RESET_PATH = '/redefinir-senha';

/**
 * Marca, só nesta aba, que o token_hash já foi validado (com a conta
 * recuperada). Permite reload sem revalidar — e sem encerrar a sessão
 * recém-recuperada — depois que o token sai da URL.
 */
export const PASSWORD_RECOVERY_VERIFIED_KEY = 'ministral:password-recovery-verified';

export interface PasswordPolicyResult {
  minLength: boolean;
  hasLowercase: boolean;
  hasUppercase: boolean;
  hasNumber: boolean;
  isValid: boolean;
}

export function checkPasswordPolicy(password: string): PasswordPolicyResult {
  const minLength = password.length >= PASSWORD_MIN_LENGTH;
  const hasLowercase = /[a-z]/.test(password);
  const hasUppercase = /[A-Z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  return {
    minLength,
    hasLowercase,
    hasUppercase,
    hasNumber,
    isValid: minLength && hasLowercase && hasUppercase && hasNumber,
  };
}

/** Itens do checklist exibido na tela de nova senha, na ordem de exibição. */
export const PASSWORD_POLICY_RULES: ReadonlyArray<{
  key: keyof Omit<PasswordPolicyResult, 'isValid'>;
  label: string;
}> = [
  { key: 'minLength', label: `Pelo menos ${PASSWORD_MIN_LENGTH} caracteres` },
  { key: 'hasLowercase', label: 'Uma letra minúscula (a-z)' },
  { key: 'hasUppercase', label: 'Uma letra maiúscula (A-Z)' },
  { key: 'hasNumber', label: 'Um número (0-9)' },
];

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  if (!normalized || normalized.length > 254) return false;
  // Validação de formato (não de existência): algo@dominio.tld, sem espaços.
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized);
}

/**
 * Detecta se a abertura atual é um retorno de link de recuperação de senha.
 * Cobre o hash do Supabase (type=recovery), a query que nós mesmos colocamos
 * no redirectTo (?recovery=1, que sobrevive à limpeza do hash pelo cliente
 * do Supabase) e a flag persistida na aba (reload depois que o hash sumiu).
 */
export function hasPasswordRecoveryMarker(input: {
  hash?: string;
  search?: string;
  pathname?: string;
  storedFlag?: string | null;
}): boolean {
  if (input.storedFlag === '1') return true;
  if ((input.pathname || '').replace(/\/+$/, '') === PASSWORD_RESET_PATH) return true;
  const hash = input.hash || '';
  if (/(^|[#&])type=recovery(&|$)/.test(hash)) return true;
  const search = input.search || '';
  try {
    return new URLSearchParams(search).get('recovery') === '1';
  } catch {
    return false;
  }
}

/** Erros de sessão expirada/ausente pedem um novo link, não nova tentativa. */
export function isSessionExpiredAuthError(message: string, code?: string): boolean {
  const haystack = `${code || ''} ${message || ''}`.toLowerCase();
  return (
    haystack.includes('session_not_found') ||
    haystack.includes('auth session missing') ||
    haystack.includes('session missing') ||
    haystack.includes('jwt expired') ||
    haystack.includes('token has expired') ||
    haystack.includes('refresh_token_not_found') ||
    haystack.includes('invalid refresh token')
  );
}

/**
 * Traduz os erros conhecidos do Supabase Auth para pt-BR.
 * Nunca devolve a mensagem crua em inglês para a tela: o que não for
 * reconhecido vira uma mensagem genérica em português.
 */
export function translateAuthError(
  message: string | undefined | null,
  code?: string,
): string {
  const raw = (message || '').trim();
  const haystack = `${code || ''} ${raw}`.toLowerCase();

  if (
    haystack.includes('same_password') ||
    haystack.includes('different from the old password') ||
    haystack.includes('should be different')
  ) {
    return 'A nova senha precisa ser diferente da senha atual. Escolha outra senha.';
  }

  if (
    haystack.includes('weak_password') ||
    haystack.includes('password should contain') ||
    haystack.includes('password should be at least') ||
    haystack.includes('password is too weak')
  ) {
    return `Senha fraca: use pelo menos ${PASSWORD_MIN_LENGTH} caracteres, com letra minúscula, letra maiúscula e número.`;
  }

  if (isSessionExpiredAuthError(raw, code)) {
    return 'Sua sessão de recuperação expirou. Peça um novo link de redefinição de senha.';
  }

  if (
    haystack.includes('otp_expired') ||
    haystack.includes('email link is invalid or has expired') ||
    haystack.includes('link is invalid or has expired')
  ) {
    return 'Este link de recuperação expirou ou já foi usado. Peça um novo link.';
  }

  if (
    haystack.includes('over_email_send_rate_limit') ||
    haystack.includes('email rate limit') ||
    haystack.includes('rate limit') ||
    haystack.includes('you can only request this after')
  ) {
    return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.';
  }

  if (
    haystack.includes('invalid login credentials') ||
    haystack.includes('invalid_credentials')
  ) {
    return 'E-mail ou senha incorretos. Confira os dados e tente novamente.';
  }

  if (haystack.includes('email not confirmed')) {
    return 'Seu e-mail ainda não foi confirmado. Verifique sua caixa de entrada.';
  }

  if (
    haystack.includes('failed to fetch') ||
    haystack.includes('network') ||
    haystack.includes('fetch failed')
  ) {
    return 'Erro de conexão. Verifique sua internet e tente novamente.';
  }

  return 'Não foi possível concluir agora. Tente novamente em instantes.';
}

export interface PasswordRecoveryLink {
  /** A abertura atual é a rota/marcador de recuperação de senha. */
  isRecovery: boolean;
  /** token_hash do link novo (null no fluxo legado, sem token na URL). */
  tokenHash: string | null;
  type: string | null;
}

/**
 * Interpreta a URL de abertura do link de recuperação.
 * Link novo: /redefinir-senha?token_hash=...&type=recovery — o token só é
 * consumido quando o app chama verifyOtp (POST), então scanner de e-mail
 * ou prefetch (GET) não queima o link. Legado: ?recovery=1 ou hash
 * type=recovery (sessão já criada pelo action_link do Supabase).
 */
export function parsePasswordRecoveryLink(input: {
  pathname?: string;
  search?: string;
  hash?: string;
  storedFlag?: string | null;
}): PasswordRecoveryLink {
  const params = new URLSearchParams(input.search || '');
  const tokenHash = (params.get('token_hash') || '').trim() || null;
  const type = (params.get('type') || '').trim() || null;
  const isRecovery =
    hasPasswordRecoveryMarker(input) || (tokenHash !== null && type === 'recovery');
  return { isRecovery, tokenHash, type };
}

/**
 * Origem canônica do app para o link de redefinição de senha.
 * O link NUNCA sai do APP_ORIGIN/APP_DOMAIN genéricos: em produção o
 * APP_ORIGIN aponta para a página de vendas (vendas.ministral.app) e o
 * link do e-mail caiu lá, onde não existe a tela de nova senha (falha
 * real de 22/12). Só a variável dedicada AUTH_APP_ORIGIN pode trocar a
 * origem, e apenas se for uma origem https válida.
 */
export const PASSWORD_RECOVERY_CANONICAL_ORIGIN = 'https://ministral.app';

export function resolvePasswordRecoveryOrigin(input?: {
  authAppOrigin?: string | null;
  /** Ignorados de propósito: APP_ORIGIN/APP_DOMAIN podem ser de vendas. */
  appOrigin?: string | null;
  appDomain?: string | null;
}): string {
  const raw = (input?.authAppOrigin || '').trim().replace(/^["']|["']$/g, '');
  if (!raw) return PASSWORD_RECOVERY_CANONICAL_ORIGIN;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname) {
      return PASSWORD_RECOVERY_CANONICAL_ORIGIN;
    }
    // Só a origem (esquema + host + porta): caminho/query/hash não entram.
    return url.origin;
  } catch {
    return PASSWORD_RECOVERY_CANONICAL_ORIGIN;
  }
}

/**
 * Monta o link do e-mail de redefinição a partir do hashed_token do
 * admin.generateLink. Não usa o action_link do Supabase: aquele faz GET em
 * /auth/v1/verify e consome o token de uso único antes de o app abrir
 * (scanner/prefetch queima o link; com outra sessão viva no navegador, o
 * app entrava na conta antiga e a segunda abertura já dizia "expirado").
 * A origem passa pela resolução canônica: mesmo que quem chama passe uma
 * origem http/inválida, o link sai de https://ministral.app.
 */
export function buildPasswordResetLink(recoveryOrigin: string, hashedToken: string): string {
  const origin = resolvePasswordRecoveryOrigin({ authAppOrigin: recoveryOrigin });
  const query = new URLSearchParams({ token_hash: hashedToken, type: 'recovery' });
  return `${origin}${PASSWORD_RESET_PATH}?${query.toString()}`;
}

/** Impressão digital curta do token (não é o token) p/ guardar na aba. */
export function recoveryTokenFingerprint(tokenHash: string): string {
  let hash = 5381;
  for (let i = 0; i < tokenHash.length; i += 1) {
    hash = ((hash << 5) + hash + tokenHash.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16);
}

export interface RecoveryVerificationResult {
  ok: boolean;
  /** E-mail da conta recuperada (quando ok). */
  email: string | null;
  errorMessage: string | null;
  errorCode: string | null;
}

export interface RecoveryVerificationDeps {
  /** Encerra só a sessão deste navegador (scope: 'local'). */
  signOutLocal: () => Promise<unknown>;
  verifyOtp: (input: {
    token_hash: string;
    type: 'recovery';
  }) => Promise<{
    data: { user: { email?: string | null } | null } | null;
    error: { message: string; code?: string } | null;
  }>;
}

// Um token, uma validação: StrictMode/remount reaproveita a mesma promise
// em vez de chamar verifyOtp de novo (a segunda chamada já daria expirado).
const verificationByFingerprint = new Map<string, Promise<RecoveryVerificationResult>>();

/**
 * Valida o token_hash do link garantindo a ordem que faltava no teste real:
 * primeiro encerra localmente qualquer sessão existente neste navegador
 * (a conta antiga nunca aparece), só depois consome o token no verifyOtp.
 */
export function runPasswordRecoveryVerification(
  tokenHash: string,
  deps: RecoveryVerificationDeps,
): Promise<RecoveryVerificationResult> {
  const fingerprint = recoveryTokenFingerprint(tokenHash);
  const existing = verificationByFingerprint.get(fingerprint);
  if (existing) return existing;

  const promise = (async (): Promise<RecoveryVerificationResult> => {
    try {
      await deps.signOutLocal();
    } catch {
      // Mesmo se o signOut local falhar, o verifyOtp substitui a sessão.
    }
    try {
      const { data, error } = await deps.verifyOtp({ token_hash: tokenHash, type: 'recovery' });
      if (error) {
        return {
          ok: false,
          email: null,
          errorMessage: error.message,
          errorCode: error.code || null,
        };
      }
      return { ok: true, email: data?.user?.email || null, errorMessage: null, errorCode: null };
    } catch (err: unknown) {
      return {
        ok: false,
        email: null,
        errorMessage: err instanceof Error ? err.message : 'erro desconhecido',
        errorCode: null,
      };
    }
  })();

  verificationByFingerprint.set(fingerprint, promise);
  return promise;
}

/** Pede um novo link pelo endpoint do servidor (mesmo da tela de login). */
export async function requestPasswordResetLink(
  email: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: boolean; message: string }> {
  try {
    const response = await fetchFn('/api/auth/password-reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: normalizeEmail(email) }),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      message?: string;
      error?: string;
    };
    if (!response.ok) {
      return {
        ok: false,
        message: payload.error || 'Não foi possível enviar agora. Tente novamente em instantes.',
      };
    }
    return {
      ok: true,
      message:
        payload.message ||
        'Se houver uma conta com esse e-mail, enviamos um link para redefinir a senha. Verifique sua caixa de entrada e também a caixa de spam.',
    };
  } catch {
    return { ok: false, message: 'Erro de conexão. Verifique sua internet e tente novamente.' };
  }
}
