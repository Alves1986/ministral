-- Link de novo ministério: o admin da igreja gera um link (uso único, 7 dias)
-- e o líder cria o ministério dentro da organização, entrando como admin
-- DAQUELE ministério (ministry_members.role='admin'), sem profiles.is_admin.

CREATE TABLE IF NOT EXISTS public.ministry_creation_invites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token TEXT NOT NULL UNIQUE,
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    used_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_ministry_id UUID REFERENCES public.organization_ministries(id) ON DELETE SET NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ministry_creation_invites_org_idx
    ON public.ministry_creation_invites (organization_id, created_at DESC);

ALTER TABLE public.ministry_creation_invites ENABLE ROW LEVEL SECURITY;
-- Sem policies: acesso somente pelas RPCs SECURITY DEFINER abaixo.
REVOKE ALL ON public.ministry_creation_invites FROM anon, authenticated;

-- Limite de ministérios por plano (mesma regra de create_org_ministry/planPolicy)
CREATE OR REPLACE FUNCTION public.ministry_plan_limit(p_plan_type TEXT)
RETURNS INT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE p_plan_type
        WHEN 'trial' THEN 2
        WHEN 'pro' THEN 3
        ELSE NULL  -- enterprise: ilimitado
    END;
$$;

CREATE OR REPLACE FUNCTION public.create_ministry_creation_invite(p_org_id UUID)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_profile_id UUID := auth.uid();
    v_is_org_admin BOOLEAN;
    v_token TEXT;
    v_invite_id UUID;
    v_expires_at TIMESTAMPTZ := now() + interval '7 days';
BEGIN
    IF v_profile_id IS NULL THEN
        RETURN json_build_object('success', false, 'code', 'unauthenticated', 'message', 'Faça login para gerar o link.');
    END IF;

    SELECT is_admin INTO v_is_org_admin
    FROM public.profiles
    WHERE id = v_profile_id AND organization_id = p_org_id;

    IF NOT COALESCE(v_is_org_admin, false) AND NOT is_super_admin() THEN
        RETURN json_build_object('success', false, 'code', 'forbidden', 'message', 'Apenas o administrador da igreja pode gerar link de novo ministério.');
    END IF;

    v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

    INSERT INTO public.ministry_creation_invites (token, organization_id, created_by, expires_at)
    VALUES (v_token, p_org_id, v_profile_id, v_expires_at)
    RETURNING id INTO v_invite_id;

    RETURN json_build_object(
        'success', true,
        'invite_id', v_invite_id,
        'token', v_token,
        'expires_at', v_expires_at
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_ministry_creation_invite(p_token TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_invite public.ministry_creation_invites%ROWTYPE;
    v_org_name TEXT;
    v_plan_type TEXT;
    v_count INT;
    v_limit INT;
    v_status TEXT;
BEGIN
    SELECT * INTO v_invite
    FROM public.ministry_creation_invites
    WHERE token = trim(p_token);

    IF NOT FOUND THEN
        RETURN json_build_object('success', false, 'status', 'invalid', 'message', 'Link inválido. Peça um novo link ao administrador da igreja.');
    END IF;

    SELECT name, plan_type INTO v_org_name, v_plan_type
    FROM public.organizations WHERE id = v_invite.organization_id;

    SELECT count(*) INTO v_count
    FROM public.organization_ministries WHERE organization_id = v_invite.organization_id;

    v_limit := public.ministry_plan_limit(v_plan_type);

    v_status := CASE
        WHEN v_invite.revoked_at IS NOT NULL THEN 'revoked'
        WHEN v_invite.used_at IS NOT NULL THEN 'used'
        WHEN v_invite.expires_at < now() THEN 'expired'
        ELSE 'valid'
    END;

    RETURN json_build_object(
        'success', v_status = 'valid',
        'status', v_status,
        'organization_id', v_invite.organization_id,
        'organization_name', v_org_name,
        'expires_at', v_invite.expires_at,
        'plan_type', v_plan_type,
        'ministries_count', v_count,
        'ministries_limit', v_limit,
        'plan_limit_reached', v_limit IS NOT NULL AND v_count >= v_limit,
        'message', CASE v_status
            WHEN 'revoked' THEN 'Este link foi revogado pelo administrador da igreja.'
            WHEN 'used' THEN 'Este link já foi utilizado. Cada link cria um único ministério.'
            WHEN 'expired' THEN 'Este link expirou (validade de 7 dias). Peça um novo ao administrador da igreja.'
            ELSE NULL
        END
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.confirm_ministry_creation(
    p_token TEXT,
    p_label TEXT,
    p_code TEXT DEFAULT NULL
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_profile_id UUID := auth.uid();
    v_invite public.ministry_creation_invites%ROWTYPE;
    v_label TEXT := trim(COALESCE(p_label, ''));
    v_plan_type TEXT;
    v_count INT;
    v_limit INT;
    v_code TEXT;
    v_base_code TEXT;
    v_suffix INT := 1;
    v_new_ministry_id UUID;
    v_profile public.profiles%ROWTYPE;
    v_email TEXT;
    v_name TEXT;
BEGIN
    IF v_profile_id IS NULL THEN
        RETURN json_build_object('success', false, 'code', 'unauthenticated', 'message', 'Faça login ou crie sua conta para confirmar o novo ministério.');
    END IF;

    IF length(v_label) < 2 THEN
        RETURN json_build_object('success', false, 'code', 'invalid_label', 'message', 'Informe o nome do novo ministério.');
    END IF;

    SELECT * INTO v_invite
    FROM public.ministry_creation_invites
    WHERE token = trim(p_token)
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN json_build_object('success', false, 'code', 'invalid', 'message', 'Link inválido. Peça um novo link ao administrador da igreja.');
    END IF;
    IF v_invite.revoked_at IS NOT NULL THEN
        RETURN json_build_object('success', false, 'code', 'revoked', 'message', 'Este link foi revogado pelo administrador da igreja.');
    END IF;
    IF v_invite.used_at IS NOT NULL THEN
        RETURN json_build_object('success', false, 'code', 'used', 'message', 'Este link já foi utilizado. Cada link cria um único ministério.');
    END IF;
    IF v_invite.expires_at < now() THEN
        RETURN json_build_object('success', false, 'code', 'expired', 'message', 'Este link expirou (validade de 7 dias). Peça um novo ao administrador da igreja.');
    END IF;

    SELECT * INTO v_profile FROM public.profiles WHERE id = v_profile_id;
    IF FOUND AND v_profile.organization_id IS NOT NULL
       AND v_profile.organization_id <> v_invite.organization_id THEN
        RETURN json_build_object('success', false, 'code', 'other_organization', 'message', 'Sua conta já pertence a outra igreja no Ministral. Fale com o administrador para usar a conta certa.');
    END IF;

    -- Trava do plano na confirmação
    SELECT plan_type INTO v_plan_type FROM public.organizations WHERE id = v_invite.organization_id;
    SELECT count(*) INTO v_count FROM public.organization_ministries WHERE organization_id = v_invite.organization_id;
    v_limit := public.ministry_plan_limit(v_plan_type);

    IF v_limit IS NOT NULL AND v_count >= v_limit THEN
        BEGIN
            INSERT INTO public.notifications (organization_id, title, message, type, target_user_id)
            VALUES (
                v_invite.organization_id,
                'Limite de ministérios atingido',
                'Um líder tentou criar o ministério "' || v_label || '" pelo link, mas o plano atual permite no máximo ' || v_limit || ' ministérios. Faça upgrade para liberar novos ministérios.',
                'warning',
                v_invite.created_by
            );
        EXCEPTION WHEN OTHERS THEN
            NULL; -- notificação é acessória; o bloqueio é o que importa
        END;
        RETURN json_build_object(
            'success', false,
            'code', 'plan_limit',
            'plan_type', v_plan_type,
            'ministries_limit', v_limit,
            'message', 'A igreja atingiu o limite de ' || v_limit || ' ministérios do plano atual. O administrador foi avisado e precisa fazer upgrade para liberar o novo ministério.'
        );
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.organization_ministries
        WHERE organization_id = v_invite.organization_id
          AND lower(trim(label)) = lower(v_label)
    ) THEN
        RETURN json_build_object('success', false, 'code', 'duplicate', 'message', 'Já existe um ministério com esse nome nesta igreja.');
    END IF;

    -- Sigla: usa a sugerida (sanitizada) ou deriva do nome; garante unicidade
    v_base_code := upper(regexp_replace(COALESCE(NULLIF(trim(p_code), ''), v_label), '[^A-Za-z0-9]+', '-', 'g'));
    v_base_code := trim(both '-' from left(v_base_code, 10));
    IF v_base_code = '' THEN v_base_code := 'MIN'; END IF;
    v_code := v_base_code;
    WHILE EXISTS (
        SELECT 1 FROM public.organization_ministries
        WHERE organization_id = v_invite.organization_id AND code = v_code
    ) LOOP
        v_suffix := v_suffix + 1;
        v_code := left(v_base_code, 8) || '-' || v_suffix;
    END LOOP;

    INSERT INTO public.organization_ministries (organization_id, code, label)
    VALUES (v_invite.organization_id, v_code, v_label)
    RETURNING id INTO v_new_ministry_id;

    INSERT INTO public.ministry_settings (ministry_id, organization_id, display_name)
    VALUES (v_new_ministry_id, v_invite.organization_id, v_label)
    ON CONFLICT (ministry_id) DO NOTHING;

    -- Líder entra como admin DESTE ministério (sem profiles.is_admin)
    INSERT INTO public.ministry_members (profile_id, ministry_id, organization_id, role)
    VALUES (v_profile_id, v_new_ministry_id, v_invite.organization_id, 'admin')
    ON CONFLICT (profile_id, ministry_id) DO UPDATE SET role = 'admin';

    SELECT email,
           COALESCE(raw_user_meta_data->>'full_name', raw_user_meta_data->>'name')
    INTO v_email, v_name
    FROM auth.users WHERE id = v_profile_id;

    INSERT INTO public.profiles (id, name, email, organization_id, ministry_id, allowed_ministries, is_admin, is_super_admin)
    VALUES (
        v_profile_id,
        COALESCE(NULLIF(v_name, ''), split_part(COALESCE(v_email, 'Líder'), '@', 1)),
        v_email,
        v_invite.organization_id,
        v_new_ministry_id,
        ARRAY[v_new_ministry_id],
        false,
        false
    )
    ON CONFLICT (id) DO UPDATE SET
        organization_id = COALESCE(public.profiles.organization_id, EXCLUDED.organization_id),
        ministry_id = EXCLUDED.ministry_id,
        allowed_ministries = CASE
            WHEN public.profiles.allowed_ministries IS NULL THEN ARRAY[v_new_ministry_id]
            WHEN v_new_ministry_id = ANY(public.profiles.allowed_ministries) THEN public.profiles.allowed_ministries
            ELSE array_append(public.profiles.allowed_ministries, v_new_ministry_id)
        END;
        -- is_admin/is_super_admin propositalmente intocados

    UPDATE public.ministry_creation_invites
    SET used_at = now(), used_by = v_profile_id, created_ministry_id = v_new_ministry_id
    WHERE id = v_invite.id;

    BEGIN
        INSERT INTO public.notifications (organization_id, ministry_id, title, message, type, target_user_id)
        VALUES (
            v_invite.organization_id,
            v_new_ministry_id,
            'Novo ministério criado pelo link',
            'O ministério "' || v_label || '" foi criado e o líder já entrou como administrador dele.',
            'info',
            v_invite.created_by
        );
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    RETURN json_build_object(
        'success', true,
        'ministry_id', v_new_ministry_id,
        'code', v_code,
        'label', v_label,
        'message', 'Ministério criado com sucesso. Você é o administrador dele.'
    );
EXCEPTION
    WHEN unique_violation THEN
        RETURN json_build_object('success', false, 'code', 'duplicate', 'message', 'Já existe um ministério com esse nome/código nesta igreja.');
END;
$$;

CREATE OR REPLACE FUNCTION public.list_ministry_creation_invites(p_org_id UUID)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_profile_id UUID := auth.uid();
    v_is_org_admin BOOLEAN;
    v_result JSON;
BEGIN
    SELECT is_admin INTO v_is_org_admin
    FROM public.profiles
    WHERE id = v_profile_id AND organization_id = p_org_id;

    IF NOT COALESCE(v_is_org_admin, false) AND NOT is_super_admin() THEN
        RETURN json_build_object('success', false, 'code', 'forbidden', 'message', 'Acesso negado.');
    END IF;

    SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t.created_at DESC), '[]'::json)
    INTO v_result
    FROM (
        SELECT
            i.id, i.token, i.expires_at, i.used_at, i.revoked_at, i.created_at,
            m.label AS created_ministry_label,
            CASE
                WHEN i.revoked_at IS NOT NULL THEN 'revoked'
                WHEN i.used_at IS NOT NULL THEN 'used'
                WHEN i.expires_at < now() THEN 'expired'
                ELSE 'pending'
            END AS status
        FROM public.ministry_creation_invites i
        LEFT JOIN public.organization_ministries m ON m.id = i.created_ministry_id
        WHERE i.organization_id = p_org_id
        ORDER BY i.created_at DESC
        LIMIT 20
    ) t;

    RETURN json_build_object('success', true, 'invites', v_result);
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_ministry_creation_invite(p_invite_id UUID)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_profile_id UUID := auth.uid();
    v_invite public.ministry_creation_invites%ROWTYPE;
    v_is_org_admin BOOLEAN;
BEGIN
    SELECT * INTO v_invite FROM public.ministry_creation_invites WHERE id = p_invite_id;
    IF NOT FOUND THEN
        RETURN json_build_object('success', false, 'code', 'invalid', 'message', 'Link não encontrado.');
    END IF;

    SELECT is_admin INTO v_is_org_admin
    FROM public.profiles
    WHERE id = v_profile_id AND organization_id = v_invite.organization_id;

    IF NOT COALESCE(v_is_org_admin, false) AND NOT is_super_admin() THEN
        RETURN json_build_object('success', false, 'code', 'forbidden', 'message', 'Acesso negado.');
    END IF;

    UPDATE public.ministry_creation_invites
    SET revoked_at = now()
    WHERE id = p_invite_id AND used_at IS NULL AND revoked_at IS NULL;

    RETURN json_build_object('success', true, 'message', 'Link revogado.');
END;
$$;

REVOKE ALL ON FUNCTION public.create_ministry_creation_invite(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_ministry_creation_invite(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.confirm_ministry_creation(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_ministry_creation_invites(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.revoke_ministry_creation_invite(UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.create_ministry_creation_invite(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_ministry_creation_invite(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_ministry_creation(TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_ministry_creation_invites(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_ministry_creation_invite(UUID) TO authenticated;
