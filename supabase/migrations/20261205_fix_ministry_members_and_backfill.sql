-- ============================================================
-- Migração: Compatibilidade de organization_id em ministry_members + Backfill de membros convidados
-- Data: 2026-12-05
-- Problema: A Edge Function legada accept-invite enviava a coluna organization_id ao inserir em
-- public.ministry_members, mas a tabela não possuía essa coluna (erro PGRST204 silencioso),
-- deixando novos membros cadastrados apenas em profiles sem aparecer na lista do ministério.
-- ============================================================

-- 1. Adicionar coluna organization_id opcional em ministry_members para compatibilidade total
ALTER TABLE public.ministry_members
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

-- 2. Preencher organization_id nos registros já existentes de ministry_members
UPDATE public.ministry_members mm
SET organization_id = om.organization_id
FROM public.organization_ministries om
WHERE mm.ministry_id = om.id
  AND mm.organization_id IS NULL;

-- 3. Trigger leve para preencher organization_id automaticamente caso venha NULL no INSERT
CREATE OR REPLACE FUNCTION public.sync_ministry_member_org_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.organization_id IS NULL AND NEW.ministry_id IS NOT NULL THEN
        SELECT organization_id INTO NEW.organization_id
        FROM public.organization_ministries
        WHERE id = NEW.ministry_id;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_ministry_member_org_id ON public.ministry_members;
CREATE TRIGGER trg_sync_ministry_member_org_id
BEFORE INSERT OR UPDATE ON public.ministry_members
FOR EACH ROW
EXECUTE FUNCTION public.sync_ministry_member_org_id();

-- 4. Reconciliar (Backfill) todos os membros que se cadastraram por convite (presentes em profiles.allowed_ministries)
--    mas ficaram sem linha em ministry_members por conta da falha anterior.
INSERT INTO public.ministry_members (profile_id, ministry_id, organization_id, role, functions)
SELECT DISTINCT
    p.id AS profile_id,
    om.id AS ministry_id,
    om.organization_id,
    CASE WHEN COALESCE(p.is_admin, FALSE) THEN 'admin' ELSE 'member' END AS role,
    '{}'::text[] AS functions
FROM public.profiles p
CROSS JOIN LATERAL unnest(COALESCE(p.allowed_ministries, ARRAY[]::uuid[])) AS allowed_mid
JOIN public.organization_ministries om ON om.id = allowed_mid
LEFT JOIN public.ministry_members mm
    ON mm.profile_id = p.id
   AND mm.ministry_id = om.id
WHERE mm.id IS NULL
  AND (p.organization_id IS NULL OR p.organization_id = om.organization_id)
ON CONFLICT (ministry_id, profile_id) DO NOTHING;
