-- Ícone escolhido manualmente para o ministério (chave de utils/ministryIcon.ts).
-- NULL = automático pelo nome. Idempotente.
ALTER TABLE public.organization_ministries
  ADD COLUMN IF NOT EXISTS icon text;

COMMENT ON COLUMN public.organization_ministries.icon IS
  'Chave do ícone manual do ministério (ex.: louvor, midia). NULL = automático pelo nome.';
