// api/hooks/church-registered.ts
// Dispara o evento `church.registered` para o receptor de onboarding (WA-AKG)
// logo após o cadastro de uma nova organização.
//
// Por que uma rota de servidor: o cadastro acontece no navegador (Supabase
// signUp + RPC setup_new_tenant), mas o segredo do webhook
// (MINISTRAL_WEBHOOK_SECRET) não pode ficar no cliente. O navegador só chama
// esta rota autenticado com o JWT da sessão recém-criada; os dados do payload
// são lidos do banco aqui no servidor, nunca aceitos do corpo da requisição.
//
// Modos:
// - Normal ({}): exige sessão do admin dono de uma organização recém-criada.
// - Teste ({ "test": true }): exige is_super_admin e envia evento test:true
//   com dados fictícios — o receptor confirma e não contata ninguém.
//
// Falha aqui nunca quebra o cadastro: o cliente dispara sem aguardar
// (fire-and-forget) e esta rota só registra o resultado em log/resposta.
//
// Contrato completo: docs/MINISTRAL-WEBHOOK-ONBOARDING.md

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import {
  DEFAULT_MINISTRAL_WEBHOOK_URL,
  buildChurchRegisteredPayload,
  deliverChurchRegisteredWebhook,
} from '../../services/webhook/ministralOnboarding.js';

// Só organizações recém-criadas disparam o onboarding. A janela generosa
// permite re-disparo manual pelo dono se a primeira entrega falhar; o
// receptor deduplica pelo event_id determinístico (evt_<organization_id>).
const MAX_ORG_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function sanitizeSource(raw: unknown): string {
  const value = String(raw || '').trim().slice(0, 120);
  return value || 'ministral.app';
}

// Variáveis coladas no painel da Vercel às vezes vêm com espaços ou aspas
// envolventes; o Supabase recusa a chave nesse formato ("Sessão inválida").
// Mesmo tratamento de api/invite/accept.ts.
function cleanEnv(raw: string | undefined): string {
  return (raw || '').trim().replace(/^["']|["']$/g, '');
}

function firstEnv(...values: Array<string | undefined>): string {
  for (const value of values) {
    const cleaned = cleanEnv(value);
    if (cleaned) return cleaned;
  }
  return '';
}

export default async function handler(req: any, res: any) {
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const secret = cleanEnv(process.env.MINISTRAL_WEBHOOK_SECRET);
  if (!secret) {
    console.warn('[api/hooks/church-registered] MINISTRAL_WEBHOOK_SECRET não configurada; webhook não disparado.');
    return res.status(503).json({ success: false, error: 'Webhook de onboarding não configurado.' });
  }
  const webhookUrl =
    cleanEnv(process.env.MINISTRAL_WEBHOOK_URL) || DEFAULT_MINISTRAL_WEBHOOK_URL;

  const supabaseUrl = firstEnv(
    process.env.SUPABASE_URL,
    process.env.VITE_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_URL,
  );
  // A sessão é validada com a chave pública — a mesma que o navegador usa
  // para logar (VITE_SUPABASE_KEY na Vercel) e que as rotas api/ai/* já
  // preferem. A service key só entra nas leituras do banco; se ela estiver
  // com formato ou origem errada, a validação do token não cai junto.
  const publicKey = firstEnv(
    process.env.VITE_SUPABASE_KEY,
    process.env.SUPABASE_ANON_KEY,
    process.env.VITE_SUPABASE_ANON_KEY,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
  const serviceKey = firstEnv(
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    process.env.SERVICE_ROLE_KEY,
    process.env.SUPABASE_SECRET_KEY,
  );
  const authKey = publicKey || serviceKey;
  if (!supabaseUrl || !authKey) {
    return res.status(500).json({ error: 'Configuração Supabase incompleta no servidor.' });
  }

  const authHeader = String(req.headers?.authorization || '');
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Não autorizado. Token de sessão ausente.' });
  }

  try {
    const token = authHeader.slice('Bearer '.length).trim();
    const authClient = createClient(supabaseUrl, authKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const {
      data: { user },
      error: authError,
    } = await authClient.auth.getUser(token);
    if (authError || !user) {
      // Motivo real só no log do servidor; para o cliente, 401 genérico.
      // Nunca logar token nem chave.
      console.warn('[api/hooks/church-registered] getUser recusou a sessão:', {
        message: authError?.message || 'usuário ausente na resposta',
        status: (authError as any)?.status,
        name: authError?.name,
      });
      return res.status(401).json({ error: 'Sessão inválida ou expirada.' });
    }

    // Leituras do banco: cliente admin (service key) quando existir, para
    // enxergar perfil/organização sem depender de RLS. Se a leitura admin
    // falhar ou não achar o perfil, cai para o cliente público carregando
    // o token do usuário, para a RLS enxergar o próprio perfil — assim o
    // fluxo real de cadastro continua funcionando mesmo com a service key
    // mal configurada.
    const userClient = createClient(supabaseUrl, publicKey || authKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const adminClient = serviceKey
      ? createClient(supabaseUrl, serviceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;

    const readProfile = (client: any) =>
      client
        .from('profiles')
        .select('id, name, email, whatsapp, organization_id, is_admin, is_super_admin')
        .eq('id', user.id)
        .maybeSingle();

    let sb: any = adminClient || userClient;
    let { data: profile, error: profileError } = await readProfile(sb);
    if ((!profile || profileError) && adminClient) {
      if (profileError) {
        console.warn('[api/hooks/church-registered] Leitura admin do perfil falhou, usando cliente do usuário:', {
          message: profileError.message,
          code: (profileError as any).code,
        });
      }
      const fallback = await readProfile(userClient);
      if (fallback.data) {
        profile = fallback.data;
        profileError = null;
        sb = userClient;
      } else if (fallback.error) {
        console.warn('[api/hooks/church-registered] Leitura do perfil com token do usuário também falhou:', {
          message: fallback.error.message,
          code: (fallback.error as any).code,
        });
      }
    }
    if (!profile) {
      return res.status(403).json({ error: 'Perfil não encontrado.' });
    }

    const isTest = req.body?.test === true;
    const source = sanitizeSource(req.body?.source);

    if (isTest) {
      if (!profile.is_super_admin) {
        return res.status(403).json({ error: 'Evento de teste exige super admin.' });
      }
      const payload = buildChurchRegisteredPayload({
        churchId: 'church_test',
        churchName: 'Igreja de Teste (webhook)',
        ownerName: profile.name || 'Super Admin',
        ownerEmail: profile.email || user.email || 'teste@ministral.app',
        ownerWhatsapp: null,
        whatsappOptIn: false,
        plan: 'enterprise_trial',
        trialEndsAt: null,
        source,
        test: true,
        eventId: `evt_test_${randomUUID()}`,
      });
      const result = await deliverChurchRegisteredWebhook({ url: webhookUrl, secret, payload });
      console.log('[api/hooks/church-registered] Evento de teste:', result);
      return res.status(result.delivered ? 200 : 502).json({
        success: result.delivered,
        test: true,
        event_id: payload.event_id,
        attempts: result.attempts,
        receiver_status: result.status,
        error: result.error,
      });
    }

    if (!profile.organization_id || !profile.is_admin) {
      return res.status(403).json({ error: 'Apenas o admin de uma organização pode disparar o onboarding.' });
    }

    const { data: org } = await sb
      .from('organizations')
      .select('id, name, plan_type, billing_status, trial_ends_at, created_at')
      .eq('id', profile.organization_id)
      .maybeSingle();
    if (!org) {
      return res.status(404).json({ error: 'Organização não encontrada.' });
    }

    const createdAtMs = org.created_at ? Date.parse(org.created_at) : NaN;
    if (!Number.isNaN(createdAtMs) && Date.now() - createdAtMs > MAX_ORG_AGE_MS) {
      return res.status(200).json({
        success: false,
        skipped: true,
        error: 'Organização antiga demais para disparo de onboarding.',
      });
    }

    const plan =
      org.plan_type === 'enterprise' && org.billing_status === 'trial'
        ? 'enterprise_trial'
        : org.plan_type || null;

    // Consentimento do checkbox do cadastro, gravado em
    // profiles.whatsapp_opt_in. Consulta separada de propósito: se a
    // migration 20261212_profiles_whatsapp_opt_in ainda não foi aplicada,
    // só esta leitura falha e o opt-in vai false — o resto do payload
    // continua sendo entregue normalmente.
    let whatsappOptIn = false;
    const { data: optInRow, error: optInError } = await sb
      .from('profiles')
      .select('whatsapp_opt_in')
      .eq('id', user.id)
      .maybeSingle();
    if (!optInError) {
      whatsappOptIn = optInRow?.whatsapp_opt_in === true;
    }

    const payload = buildChurchRegisteredPayload({
      churchId: org.id,
      churchName: org.name,
      // O cadastro atual não coleta cidade/estado da igreja.
      city: null,
      state: null,
      ownerName: profile.name || '',
      ownerEmail: profile.email || user.email || '',
      ownerWhatsapp: profile.whatsapp || null,
      // Consentimento explícito do checkbox opcional do cadastro.
      // Sem marcação (ou sem a migration aplicada), vai false.
      whatsappOptIn,
      plan,
      trialEndsAt: org.trial_ends_at || null,
      source,
      test: false,
    });

    const result = await deliverChurchRegisteredWebhook({ url: webhookUrl, secret, payload });
    if (!result.delivered) {
      console.warn('[api/hooks/church-registered] Falha na entrega:', {
        event_id: payload.event_id,
        attempts: result.attempts,
        status: result.status,
        error: result.error,
      });
    }
    return res.status(result.delivered ? 200 : 502).json({
      success: result.delivered,
      event_id: payload.event_id,
      attempts: result.attempts,
      receiver_status: result.status,
      error: result.error,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Falha ao disparar webhook de onboarding.';
    console.error('[api/hooks/church-registered] Erro:', message);
    return res.status(500).json({ success: false, error: message });
  }
}
