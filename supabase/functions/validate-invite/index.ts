import { serve } from "https://deno.land/std@0.177.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const ALLOWED_ORIGIN = Deno.env.get('APP_ORIGIN') || 'https://ministral.app';

const ALLOWED_ORIGINS = new Set([
  ALLOWED_ORIGIN,
  'https://ministral.app',
  'https://www.ministral.app',
  'https://app.ministral.app',
  'https://ministral.vercel.app',
  'http://localhost:3000',
  'http://localhost:5173',
]);

function getCorsHeaders(req: Request) {
  const origin = req.headers.get('origin') || '';
  const resolvedOrigin = ALLOWED_ORIGINS.has(origin) ? origin : ALLOWED_ORIGIN;
  return {
    'Access-Control-Allow-Origin': resolvedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Vary': 'Origin',
  };
}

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
    // Label simples legado
  }
  return { ministry_name: rawLabel };
}

serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { token } = await req.json()

    if (!token) {
      return new Response(
        JSON.stringify({ valid: false, message: 'Token is required' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
      )
    }

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    )

    // Validar o token no banco
    const { data: invite, error: inviteError } = await supabaseAdmin
      .from('invite_tokens')
      .select(`
        token, organization_id, ministry_id, label,
        expires_at, used,
        organization_ministries!ministry_id (label),
        organizations!organization_id (name)
      `)
      .eq('token', token)
      .maybeSingle()

    if (inviteError || !invite) {
      return new Response(
        JSON.stringify({ valid: false, message: 'Convite inválido ou expirado.' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      )
    }

    const now = new Date()
    const expiresAt = new Date(invite.expires_at)

    if (invite.used || now > expiresAt) {
      return new Response(
        JSON.stringify({ valid: false, message: 'Convite já utilizado ou expirado.' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      )
    }

    const { data: settings } = await supabaseAdmin
      .from('ministry_settings')
      .select('roles, display_name')
      .eq('ministry_id', invite.ministry_id)
      .maybeSingle()

    const labelMeta = parseLabelMetadata((invite as any).label);
    const ministryName =
      (invite as any).organization_ministries?.label ||
      settings?.display_name ||
      labelMeta.ministry_name ||
      'Ministério';
    const roles: string[] = Array.isArray(settings?.roles)
      ? settings.roles
      : labelMeta.roles || [];

    return new Response(
      JSON.stringify({
        valid: true,
        data: {
          token: invite.token,
          organization_id: invite.organization_id,
          organization_name: (invite as any).organizations?.name || undefined,
          ministry_id: invite.ministry_id,
          ministry_name: ministryName,
          ministry_functions: roles,
          roles,
        }
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
    )

  } catch (error: any) {
    console.error('[validate-invite] Error:', error);
    return new Response(
      JSON.stringify({ valid: false, message: error?.message || 'Erro interno ao validar convite.' }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
    )
  }
})
