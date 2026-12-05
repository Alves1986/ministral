import { createClient } from '@supabase/supabase-js';

export default async function handler(req: any, res: any) {
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method Not Allowed' });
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
    ''
  ).trim().replace(/^["']|["']$/g, '');

  if (!supabaseUrl || !serviceKey) {
    return res.status(501).json({
      success: false,
      fallback_required: true,
      message: 'Service key não configurada neste ambiente; utilizar fallback.',
    });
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
    } = req.body || {};

    const cleanToken = String(token || '').trim();
    if (!cleanToken) {
      return res.status(200).json({ success: false, message: 'Token de convite ausente.' });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: invite, error: inviteError } = await supabaseAdmin
      .from('invite_tokens')
      .select('*')
      .eq('token', cleanToken)
      .maybeSingle();

    if (inviteError || !invite) {
      return res.status(200).json({ success: false, message: 'Convite inválido ou expirado.' });
    }

    const now = new Date();
    const expiresAt = new Date(invite.expires_at);
    if (invite.used || now > expiresAt) {
      return res.status(200).json({ success: false, message: 'Convite já utilizado ou expirado.' });
    }

    const selectedFunctions = Array.isArray(functions) ? functions : [];
    const safeBirthDate = birthDate && String(birthDate).trim() !== '' ? String(birthDate).trim() : null;
    const safeWhatsapp = whatsapp && String(whatsapp).trim() !== '' ? String(whatsapp).trim() : null;

    // ─── MODO 1: USUÁRIO JÁ AUTENTICADO (Google OAuth ou Login Existente) ───
    if (mode === 'authenticated') {
      const bearerToken =
        accessToken ||
        (req.headers.authorization?.startsWith('Bearer ')
          ? req.headers.authorization.slice('Bearer '.length).trim()
          : '');

      if (!bearerToken) {
        return res.status(200).json({ success: false, message: 'Sessão de usuário ausente para aceitar convite.' });
      }

      const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(bearerToken);
      if (userErr || !userData?.user) {
        return res.status(200).json({ success: false, message: 'Sessão inválida ou expirada. Faça login novamente.' });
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

      const { error: upsertProfileErr } = await supabaseAdmin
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

      if (upsertProfileErr) {
        console.error('[api/invite/accept] Erro ao atualizar profile autenticado:', upsertProfileErr);
        return res.status(200).json({ success: false, message: 'Erro ao vincular perfil à organização.' });
      }

      const { data: existingMember } = await supabaseAdmin
        .from('ministry_members')
        .select('id, role, functions')
        .eq('profile_id', authUser.id)
        .eq('ministry_id', invite.ministry_id)
        .maybeSingle();

      if (existingMember) {
        const mergedFunctions =
          selectedFunctions.length > 0
            ? selectedFunctions
            : Array.isArray(existingMember.functions)
              ? existingMember.functions
              : [];
        await supabaseAdmin
          .from('ministry_members')
          .update({
            organization_id: invite.organization_id,
            functions: mergedFunctions,
          })
          .eq('id', existingMember.id);
      } else {
        const { count: membersCount } = await supabaseAdmin
          .from('ministry_members')
          .select('id', { count: 'exact', head: true })
          .eq('ministry_id', invite.ministry_id);

        const isFirstMember = (membersCount || 0) === 0;
        const { error: insertMemberErr } = await supabaseAdmin.from('ministry_members').insert({
          profile_id: authUser.id,
          ministry_id: invite.ministry_id,
          organization_id: invite.organization_id,
          role: isFirstMember ? 'admin' : 'member',
          functions: selectedFunctions,
        });

        if (insertMemberErr) {
          console.error('[api/invite/accept] Erro ao inserir ministry_members:', insertMemberErr);
          return res.status(200).json({ success: false, message: 'Erro ao vincular membro ao ministério.' });
        }
      }

      await supabaseAdmin.from('invite_tokens').update({ used: true }).eq('token', cleanToken);

      return res.status(200).json({
        success: true,
        data: {
          user_id: authUser.id,
          organization_id: invite.organization_id,
          ministry_id: invite.ministry_id,
        },
      });
    }

    // ─── MODO 2: NOVO CADASTRO COM E-MAIL E SENHA ───────────────────────────
    if (!email || !password || !name) {
      return res.status(200).json({ success: false, message: 'Preencha nome, e-mail e senha.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanName = String(name).trim();

    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: cleanEmail,
      password: String(password),
      email_confirm: true,
      user_metadata: {
        full_name: cleanName,
        ministry_id: invite.ministry_id,
        organization_id: invite.organization_id,
      },
    });

    if (authError) {
      const msg = authError.message?.toLowerCase() || '';
      const isExisting = msg.includes('already registered') || msg.includes('already exists') || msg.includes('duplicate');
      if (isExisting) {
        return res.status(200).json({
          success: false,
          isExistingUser: true,
          message: 'Este e-mail já possui uma conta. Faça login abaixo para aceitar o convite.',
        });
      }
      console.error('[api/invite/accept] createUser error:', authError);
      return res.status(200).json({
        success: false,
        message: authError.message || 'Erro ao criar conta de acesso.',
      });
    }

    const userId = authData.user?.id;
    if (!userId) {
      return res.status(200).json({ success: false, message: 'Erro ao criar identificador do usuário.' });
    }

    const { count: membersCount } = await supabaseAdmin
      .from('ministry_members')
      .select('id', { count: 'exact', head: true })
      .eq('ministry_id', invite.ministry_id);

    const isFirstMember = (membersCount || 0) === 0;

    const { error: profileErr } = await supabaseAdmin
      .from('profiles')
      .upsert(
        {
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
        },
        { onConflict: 'id' }
      );

    if (profileErr) {
      console.error('[api/invite/accept] profile upsert error:', profileErr);
    }

    const { data: existingMember } = await supabaseAdmin
      .from('ministry_members')
      .select('id')
      .eq('profile_id', userId)
      .eq('ministry_id', invite.ministry_id)
      .maybeSingle();

    if (existingMember) {
      await supabaseAdmin
        .from('ministry_members')
        .update({
          organization_id: invite.organization_id,
          role: 'member',
          functions: selectedFunctions,
        })
        .eq('id', existingMember.id);
    } else {
      const { error: memberErr } = await supabaseAdmin.from('ministry_members').insert({
        profile_id: userId,
        ministry_id: invite.ministry_id,
        organization_id: invite.organization_id,
        role: isFirstMember ? 'admin' : 'member',
        functions: selectedFunctions,
      });
      if (memberErr) {
        console.error('[api/invite/accept] ministry_members insert error:', memberErr);
        return res.status(200).json({
          success: false,
          message: 'Erro ao vincular membro ao ministério: ' + memberErr.message,
        });
      }
    }

    await supabaseAdmin.from('invite_tokens').update({ used: true }).eq('token', cleanToken);

    return res.status(200).json({
      success: true,
      data: { user_id: userId },
    });
  } catch (err: any) {
    console.error('[api/invite/accept] Exceção:', err?.message || err);
    return res.status(200).json({
      success: false,
      message: 'Erro interno ao processar convite.',
    });
  }
}
