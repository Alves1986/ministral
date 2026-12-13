import { createClient } from '@supabase/supabase-js';

function parseLabelMetadata(rawLabel?: string | null): { ministry_name?: string; roles?: string[] } {
  if (!rawLabel) return {};
  try {
    if (rawLabel.trim().startsWith('{')) {
      const parsed = JSON.parse(rawLabel);
      return {
        ministry_name: typeof parsed.ministry_name === 'string' ? parsed.ministry_name : undefined,
        roles: Array.isArray(parsed.roles) ? parsed.roles : undefined,
      };
    }
  } catch {
    // Label legado em texto simples
  }
  return { ministry_name: rawLabel };
}

export default async function handler(req: any, res: any) {
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ valid: false, message: 'Method Not Allowed' });
  }

  const token = String(req.body?.token || '').trim();
  if (!token) {
    return res.status(400).json({ valid: false, message: 'Token de convite é obrigatório.' });
  }

  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ''
  ).trim().replace(/^["']|["']$/g, '');

  const serviceKey = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SERVICE_ROLE_KEY ||
    ''
  ).trim().replace(/^["']|["']$/g, '');

  if (!supabaseUrl || !serviceKey) {
    return res.status(501).json({
      valid: false,
      fallback_required: true,
      message: 'Service key não configurada neste ambiente; utilizar fallback.',
    });
  }

  try {
    const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: invite, error: inviteError } = await supabaseAdmin
      .from('invite_tokens')
      .select('token, organization_id, ministry_id, label, expires_at, used')
      .eq('token', token)
      .maybeSingle();

    if (inviteError || !invite) {
      return res.status(200).json({ valid: false, message: 'Convite inválido ou expirado.' });
    }

    const now = new Date();
    const expiresAt = new Date(invite.expires_at);
    if (invite.used || now > expiresAt) {
      return res.status(200).json({ valid: false, message: 'Convite já utilizado ou expirado.' });
    }

    const [ministryRes, settingsRes, orgRes] = await Promise.all([
      supabaseAdmin
        .from('organization_ministries')
        .select('label')
        .eq('id', invite.ministry_id)
        .maybeSingle(),
      supabaseAdmin
        .from('ministry_settings')
        .select('roles, display_name')
        .eq('ministry_id', invite.ministry_id)
        .maybeSingle(),
      supabaseAdmin
        .from('organizations')
        .select('name')
        .eq('id', invite.organization_id)
        .maybeSingle(),
    ]);

    const labelMeta = parseLabelMetadata(invite.label);
    const ministryName =
      ministryRes.data?.label ||
      settingsRes.data?.display_name ||
      labelMeta.ministry_name ||
      'Ministério';
    const roles: string[] = Array.isArray(settingsRes.data?.roles)
      ? settingsRes.data.roles
      : labelMeta.roles || [];

    return res.status(200).json({
      valid: true,
      data: {
        token: invite.token,
        organization_id: invite.organization_id,
        organization_name: orgRes.data?.name || undefined,
        ministry_id: invite.ministry_id,
        ministry_name: ministryName,
        ministry_functions: roles,
        roles,
      },
    });
  } catch (err: any) {
    console.error('[api/invite/validate] Erro ao validar convite:', err?.message || err);
    return res.status(500).json({
      valid: false,
      fallback_required: true,
      message: 'Erro interno ao validar convite.',
    });
  }
}
