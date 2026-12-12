-- ============================================================
-- Migração: Consentimento de WhatsApp no cadastro (onboarding)
-- ============================================================
-- O formulário de cadastro de organização ganhou um checkbox opcional:
-- "Aceito receber mensagens no WhatsApp sobre a implantação e o uso do
-- Ministral." O consentimento fica no perfil do admin que se cadastrou e
-- é lido pela rota api/hooks/church-registered para preencher
-- owner.whatsapp_opt_in no evento church.registered.
--
-- Aplicar no Supabase (SQL Editor ou CLI) antes ou junto do deploy.
-- Sem esta migration o cadastro NÃO quebra: a gravação do consentimento
-- falha de forma não bloqueante e o webhook vai com whatsapp_opt_in false.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in_at timestamptz;

COMMENT ON COLUMN public.profiles.whatsapp_opt_in IS
  'Consentimento explícito (checkbox opcional do cadastro) para receber mensagens de onboarding no WhatsApp.';
COMMENT ON COLUMN public.profiles.whatsapp_opt_in_at IS
  'Quando o consentimento de WhatsApp foi dado. NULL se nunca consentiu.';

-- Notifica o PostgREST para recarregar o schema cache imediatamente
NOTIFY pgrst, 'reload schema';
