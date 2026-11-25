-- ============================================================
-- Migração: Liberação de 3 meses gratuitos no plano Enterprise para novas organizações
-- Data: 2026-11-24
-- ============================================================

-- 1. Alterar valores default das colunas na tabela organizations
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'organizations') THEN
        ALTER TABLE public.organizations
            ALTER COLUMN plan_type SET DEFAULT 'enterprise',
            ALTER COLUMN billing_status SET DEFAULT 'trial',
            ALTER COLUMN trial_ends_at SET DEFAULT (NOW() + INTERVAL '3 months'),
            ALTER COLUMN ai_enabled SET DEFAULT true,
            ALTER COLUMN ai_tier SET DEFAULT 'enterprise',
            ALTER COLUMN ai_weekly_limit SET DEFAULT 999999,
            ALTER COLUMN ai_allowed_models SET DEFAULT 'all';
    END IF;
END $$;

-- 2. Função de trigger para garantir Enterprise + 3 meses free em qualquer inserção de nova organização
CREATE OR REPLACE FUNCTION public.set_new_org_enterprise_trial()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    -- Configurar plano Enterprise se não for explicitamente Pro
    IF NEW.plan_type IS NULL OR NEW.plan_type = 'trial' THEN
        NEW.plan_type := 'enterprise';
    END IF;

    -- Status inicial de degustação
    IF NEW.billing_status IS NULL THEN
        NEW.billing_status := 'trial';
    END IF;

    -- Período de 3 meses de trial
    IF NEW.trial_ends_at IS NULL THEN
        NEW.trial_ends_at := NOW() + INTERVAL '3 months';
    END IF;

    -- Garantir gateway padrão Asaas
    IF NEW.payment_gateway IS NULL THEN
        NEW.payment_gateway := 'asaas';
    END IF;

    -- Quotas e modelos de IA irrestritos para Enterprise
    IF NEW.ai_enabled IS NULL THEN
        NEW.ai_enabled := true;
    END IF;

    IF NEW.ai_tier IS NULL OR NEW.ai_tier = 'free' THEN
        NEW.ai_tier := 'enterprise';
    END IF;

    IF NEW.ai_weekly_limit IS NULL OR NEW.ai_weekly_limit = 25 THEN
        NEW.ai_weekly_limit := 999999;
    END IF;

    IF NEW.ai_allowed_models IS NULL OR NEW.ai_allowed_models = 'basic' THEN
        NEW.ai_allowed_models := 'all';
    END IF;

    RETURN NEW;
END;
$$;

-- 3. Vincular trigger BEFORE INSERT na tabela organizations
DROP TRIGGER IF EXISTS trg_set_new_org_enterprise_trial ON public.organizations;
CREATE TRIGGER trg_set_new_org_enterprise_trial
BEFORE INSERT ON public.organizations
FOR EACH ROW
EXECUTE FUNCTION public.set_new_org_enterprise_trial();
