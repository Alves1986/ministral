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

serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const {
      mode = 'register',
      token,
      accessToken,
      email,
      password,
      name,
      whatsapp,
      birthDate,
      functions = [],
    } = await req.json()

    if (!token) {
      return new Response(
        JSON.stringify({ success: false, message: 'Token de convite ausente.' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      )
    }

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    )

    // Validar o token no banco
    const { data: invite, error: inviteError } = await supabaseAdmin
      .from('invite_tokens')
      .select('*')
      .eq('token', token)
      .maybeSingle()

    if (inviteError || !invite) {
      return new Response(
        JSON.stringify({ success: false, message: 'Convite inválido ou expirado.' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      )
    }

    const now = new Date()
    const expiresAt = new Date(invite.expires_at)

    if (invite.used || now > expiresAt) {
      return new Response(
        JSON.stringify({ success: false, message: 'Convite já utilizado ou expirado.' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      )
    }

    const selectedFunctions = Array.isArray(functions) ? functions : [];
    const safeBirthDate = birthDate && String(birthDate).trim() !== '' ? String(birthDate).trim() : null;
    const safeWhatsapp = whatsapp && String(whatsapp).trim() !== '' ? String(whatsapp).trim() : null;

    // ─── MODO AUTENTICADO (Google OAuth ou Conta Existente) ─────────────────
    if (mode === 'authenticated') {
      const authHeader = req.headers.get('authorization') || '';
      const bearerToken = accessToken || (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '');

      if (!bearerToken) {
        return new Response(
          JSON.stringify({ success: false, message: 'Sessão de usuário ausente.' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
        )
      }

      const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(bearerToken);
      if (userErr || !userData?.user) {
        return new Response(
          JSON.stringify({ success: false, message: 'Sessão inválida ou expirada.' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
        )
      }

      const authUser = userData.user;
      const { data: existingProfile } = await supabaseAdmin
        .from('profiles')
        .select('id, name, email, whatsapp, birth_date, organization_id, ministry_id, allowed_ministries, is_admin, is_super_admin')
        .eq('id', authUser.id)
        .maybeSingle();

      const prevAllowed = Array.isArray(existingProfile?.allowed_ministries)
        ? existingProfile.allowed_ministries.filter(Boolean)
        : [];
      const mergedAllowed = Array.from(new Set([...prevAllowed, invite.ministry_id]));
      const resolvedName =
        existingProfile?.name ||
        authUser.user_metadata?.full_name ||
        authUser.user_metadata?.name ||
        name ||
        authUser.email?.split('@')[0] ||
        'Membro';

      await supabaseAdmin
        .from('profiles')
        .upsert(
          {
            id: authUser.id,
            name: resolvedName,
            email: authUser.email || existingProfile?.email || null,
            whatsapp: existingProfile?.whatsapp || safeWhatsapp,
            birth_date: existingProfile?.birth_date || safeBirthDate,
            organization_id: existingProfile?.organization_id || invite.organization_id,
            ministry_id: invite.ministry_id,
            allowed_ministries: mergedAllowed,
            is_admin: existingProfile?.is_admin ?? false,
            is_super_admin: existingProfile?.is_super_admin ?? false,
          },
          { onConflict: 'id' }
        );

      const { data: existingMember } = await supabaseAdmin
        .from('ministry_members')
        .select('id, functions')
        .eq('profile_id', authUser.id)
        .eq('ministry_id', invite.ministry_id)
        .maybeSingle();

      if (existingMember) {
        await supabaseAdmin
          .from('ministry_members')
          .update({
            functions: selectedFunctions.length > 0 ? selectedFunctions : (existingMember.functions || []),
          })
          .eq('id', existingMember.id);
      } else {
        const { count: membersCount } = await supabaseAdmin
          .from('ministry_members')
          .select('id', { count: 'exact', head: true })
          .eq('ministry_id', invite.ministry_id);

        const { error: insertMemberErr } = await supabaseAdmin.from('ministry_members').insert({
          profile_id: authUser.id,
          ministry_id: invite.ministry_id,
          role: (membersCount || 0) === 0 ? 'admin' : 'member',
          functions: selectedFunctions,
        });
        if (insertMemberErr) {
          console.error('[accept-invite] ministry_members insert error (auth mode):', insertMemberErr);
          throw insertMemberErr;
        }
      }

      await supabaseAdmin
        .from('invite_tokens')
        .update({ used: true })
        .eq('token', token);

      return new Response(
        JSON.stringify({
          success: true,
          data: {
            user_id: authUser.id,
            organization_id: invite.organization_id,
            ministry_id: invite.ministry_id,
          }
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      )
    }

    // ─── MODO REGISTRO (Novo membro com E-mail e Senha) ─────────────────────
    if (!email || !password || !name) {
      return new Response(
        JSON.stringify({ success: false, message: 'Dados incompletos' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      )
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanName = String(name).trim();

    // Criar o usuário usando o admin client
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: cleanEmail,
      password: String(password),
      email_confirm: true,
      user_metadata: {
        full_name: cleanName,
        ministry_id: invite.ministry_id,
        organization_id: invite.organization_id,
      }
    })

    if (authError) {
      const isExisting =
        authError.message?.toLowerCase().includes("already registered") ||
        authError.message?.toLowerCase().includes("already exists") ||
        authError.message?.toLowerCase().includes("duplicate");
      if (isExisting) {
        return new Response(
          JSON.stringify({
            success: false,
            isExistingUser: true,
            message: "Este e-mail já possui uma conta. Faça login para entrar no ministério."
          }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
        )
      }
      throw authError;
    }

    const userId = authData.user?.id;

    if (!userId) {
      throw new Error("Usuário criado sem ID");
    }

    // Identificar se é o primeiro do ministério para setar admin
    const { count: membersCount } = await supabaseAdmin
      .from("ministry_members")
      .select("id", { count: "exact", head: true })
      .eq("ministry_id", invite.ministry_id);

    const isFirstMember = (membersCount || 0) === 0;

    // Upsert atômico no Profile (evita falha caso trigger demore ou birthDate esteja vazio)
    await supabaseAdmin
      .from("profiles")
      .upsert({
        id: userId,
        name: cleanName,
        email: cleanEmail,
        whatsapp: safeWhatsapp,
        birth_date: safeBirthDate,
        organization_id: invite.organization_id,
        ministry_id: invite.ministry_id,
        allowed_ministries: [invite.ministry_id],
        is_admin: false,
        is_super_admin: false,
      }, { onConflict: "id" });

    // Inserir ou atualizar na ministry_members (sempre incluindo organization_id)
    const { data: existingMember } = await supabaseAdmin
      .from("ministry_members")
      .select("id")
      .eq("profile_id", userId)
      .eq("ministry_id", invite.ministry_id)
      .maybeSingle();

    if (existingMember) {
      await supabaseAdmin
        .from("ministry_members")
        .update({
          role: "member",
          functions: selectedFunctions,
        })
        .eq("id", existingMember.id);
    } else {
      const { error: insertMemberErr } = await supabaseAdmin.from("ministry_members").insert({
        profile_id: userId,
        ministry_id: invite.ministry_id,
        role: isFirstMember ? "admin" : "member",
        functions: selectedFunctions,
      });
      if (insertMemberErr) {
        console.error('[accept-invite] ministry_members insert error:', insertMemberErr);
        throw insertMemberErr;
      }
    }

    // Marcar convite como usado
    await supabaseAdmin
      .from("invite_tokens")
      .update({ used: true })
      .eq("token", token);

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          user_id: authData.user?.id
        }
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
    )

  } catch (error: any) {
    console.error('[accept-invite] Critical error:', error);
    return new Response(
      JSON.stringify({ success: false, message: 'Erro interno ao processar convite.' }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
    )
  }
})
