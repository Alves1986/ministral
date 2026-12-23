-- ============================================================
-- Reabertura do apontamento de ausência só para quem não marcou
-- + trava no banco da regra de edição.
--
-- Ordem segura: aplicar esta migration ANTES do deploy do código
-- (o código tolera as colunas ausentes, mas reabrir só funciona
-- depois dela). Nenhuma notificação é disparada por esta migration.
--
-- Como o sistema sabe quem já marcou: a própria linha em
-- member_availability é o registro (FREE = sem ausências,
-- BLK = mês indisponível, demais linhas = dias/períodos).
-- Sem linha de marca no mês = pendente. Observação (NOTE:) sozinha
-- não conta como apontamento.
-- ============================================================

-- 1. Prazo e mês da reabertura só para pendentes.
--    Mesmo formato da janela principal: timestamptz gravado com o
--    horário de parede de America/Sao_Paulo como se fosse UTC
--    (ex.: 23:59 digitado fica 23:59Z). A conversão para o instante
--    real é feita na função abaixo.
ALTER TABLE public.organization_ministries
  ADD COLUMN IF NOT EXISTS availability_reopen_until timestamptz,
  ADD COLUMN IF NOT EXISTS availability_reopen_month text;

COMMENT ON COLUMN public.organization_ministries.availability_reopen_until IS
  'Prazo (horário de parede America/Sao_Paulo gravado como UTC) da reabertura do apontamento só para quem não marcou. NULL = sem reabertura.';
COMMENT ON COLUMN public.organization_ministries.availability_reopen_month IS
  'Mês YYYY-MM ao qual a reabertura só para pendentes se refere.';

-- 2. Trava de edição em member_availability.
--    Líder do ministério (ministry_members.role = 'admin'), admin da
--    organização e super admin editam sempre (comportamento atual).
--    Membro só escreve o próprio apontamento com a janela aberta ou,
--    após o prazo, durante a reabertura do mês e apenas se ainda não
--    tinha marcado. Linhas criadas na mesma transação (o salvamento
--    insere várias de uma vez) não contam como "já marcou".
CREATE OR REPLACE FUNCTION public.enforce_availability_edit_window()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_row record;
  v_is_admin boolean := false;
  v_ministry record;
  v_month text;
  v_window_open boolean;
  v_reopen_active boolean;
  v_already_marked boolean;
BEGIN
  -- Sem usuário autenticado (service role / rotinas internas): não trava.
  IF v_actor IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  v_row := COALESCE(NEW, OLD);
  v_month := to_char(v_row.available_date, 'YYYY-MM');

  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_actor AND (p.is_admin OR p.is_super_admin)
  ) OR EXISTS (
    SELECT 1 FROM public.ministry_members mm
    WHERE mm.ministry_id = v_row.ministry_id
      AND mm.profile_id = v_actor
      AND mm.role = 'admin'
  ) INTO v_is_admin;

  IF v_is_admin THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF v_row.user_id <> v_actor THEN
    RAISE EXCEPTION 'Você só pode alterar o seu próprio apontamento de ausência.';
  END IF;

  SELECT availability_start, availability_end,
         availability_reopen_until, availability_reopen_month
    INTO v_ministry
    FROM public.organization_ministries
   WHERE id = v_row.ministry_id
     AND organization_id = v_row.organization_id;

  -- Janela: sem datas = aberta; sentinela 1970 = fechada na mão.
  -- Horário de parede gravado como UTC -> instante real em São Paulo:
  -- (valor AT TIME ZONE 'UTC') recupera o horário digitado e
  -- AT TIME ZONE 'America/Sao_Paulo' converte para o instante real.
  v_window_open :=
    CASE
      WHEN v_ministry.availability_start IS NULL
       AND v_ministry.availability_end IS NULL THEN true
      WHEN extract(year FROM v_ministry.availability_start AT TIME ZONE 'UTC') = 1970
        OR extract(year FROM v_ministry.availability_end AT TIME ZONE 'UTC') = 1970
        THEN false
      WHEN v_ministry.availability_start IS NOT NULL
       AND now() < (v_ministry.availability_start AT TIME ZONE 'UTC')
                     AT TIME ZONE 'America/Sao_Paulo' THEN false
      WHEN v_ministry.availability_end IS NOT NULL
       AND now() > (v_ministry.availability_end AT TIME ZONE 'UTC')
                     AT TIME ZONE 'America/Sao_Paulo' THEN false
      ELSE true
    END;

  IF v_window_open THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  v_reopen_active :=
    v_ministry.availability_reopen_until IS NOT NULL
    AND v_ministry.availability_reopen_month = v_month
    AND now() <= (v_ministry.availability_reopen_until AT TIME ZONE 'UTC')
                   AT TIME ZONE 'America/Sao_Paulo';

  IF NOT v_reopen_active THEN
    RAISE EXCEPTION 'O período de envio de ausências está fechado. Contate a liderança.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.member_availability ma
    WHERE ma.organization_id = v_row.organization_id
      AND ma.ministry_id = v_row.ministry_id
      AND ma.user_id = v_actor
      AND to_char(ma.available_date, 'YYYY-MM') = v_month
      AND (ma.note IS NULL OR ma.note NOT LIKE 'NOTE:%')
      AND ma.created_at < transaction_timestamp()
  ) INTO v_already_marked;

  IF v_already_marked THEN
    RAISE EXCEPTION 'Você já marcou sua indisponibilidade e o prazo de alteração terminou. Contate a liderança.';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_availability_edit_window
  ON public.member_availability;
CREATE TRIGGER trg_enforce_availability_edit_window
  BEFORE INSERT OR UPDATE OR DELETE ON public.member_availability
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_availability_edit_window();

NOTIFY pgrst, 'reload schema';
