-- ============================================================
-- Migração: Restaurar permissão EXECUTE em validate_invite e RPCs de onboarding
-- Data: 2026-12-04
-- Problema: Erro 401 (42501: permission denied for function validate_invite)
-- ao abrir link público de convite (?invite=TOKEN) como usuário anônimo.
-- ============================================================

-- 1. Remover assinatura anterior caso o tipo de retorno fosse JSON em vez de JSONB (evita erro 42P13)
DROP FUNCTION IF EXISTS public.validate_invite(TEXT);

-- 2. Garantir a função validate_invite com SECURITY DEFINER, search_path seguro
--    e retorno completo incluindo as funções (roles) do ministério.
CREATE OR REPLACE FUNCTION public.validate_invite(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_invite RECORD;
    v_ministry_label TEXT;
    v_org_name TEXT;
    v_roles JSONB;
BEGIN
    SELECT token, organization_id, ministry_id, expires_at, used
    INTO v_invite
    FROM public.invite_tokens
    WHERE token = p_token
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF v_invite.used = TRUE OR NOW() > v_invite.expires_at THEN
        RETURN NULL;
    END IF;

    SELECT label INTO v_ministry_label
    FROM public.organization_ministries
    WHERE id = v_invite.ministry_id;

    SELECT name INTO v_org_name
    FROM public.organizations
    WHERE id = v_invite.organization_id;

    SELECT COALESCE(to_jsonb(roles), '[]'::jsonb) INTO v_roles
    FROM public.ministry_settings
    WHERE ministry_id = v_invite.ministry_id
    LIMIT 1;

    RETURN jsonb_build_object(
        'token', v_invite.token,
        'organization_id', v_invite.organization_id,
        'organization_name', v_org_name,
        'ministry_id', v_invite.ministry_id,
        'ministry_name', COALESCE(v_ministry_label, 'Ministério'),
        'roles', COALESCE(v_roles, '[]'::jsonb),
        'ministry_functions', COALESCE(v_roles, '[]'::jsonb)
    );
END;
$$;

-- 2. Conceder EXECUTE para anon (visitantes abrindo o link de convite), authenticated e service_role
GRANT EXECUTE ON FUNCTION public.validate_invite(TEXT) TO anon, authenticated, service_role;

-- 3. Garantir EXECUTE nas demais RPCs críticas caso existam no schema public
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT p.oid::regprocedure AS fn_sig
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN ('setup_new_tenant', 'create_org_ministry', 'get_my_org_id', 'is_super_admin')
    LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated, service_role;', r.fn_sig);
    END LOOP;
END $$;

COMMENT ON FUNCTION public.validate_invite(TEXT) IS 'Valida token de convite de uso único e retorna metadados do ministério e funções disponíveis para cadastro.';
