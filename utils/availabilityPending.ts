import {
  getAvailabilityWindowState,
  parseAvailabilityWindowDate,
} from './availabilityWindow';

/**
 * Quem "já marcou" a indisponibilidade de um mês.
 *
 * O apontamento não tem uma tabela de submissão separada: a própria linha
 * em member_availability é o registro. Quem não tem ausência marca
 * explicitamente "mês disponível" (FREE), quem está fora o mês todo marca
 * BLK, e quem tem ausências gera uma linha por dia/período. Logo, sem
 * nenhuma dessas marcas no mês = ainda não marcou (pendente). Uma
 * observação geral sozinha (NOTE) não conta como apontamento, igual ao
 * critério que o Relatório de Indisponibilidade já usa.
 */
export function hasMarkedAvailability(
  dates: string[] | undefined | null,
  month: string,
): boolean {
  if (!dates || !month) return false;
  return dates.some((d) => {
    if (d === `${month}-FREE` || d === `${month}-BLK`) return true;
    // Dia/período: YYYY-MM-DD, YYYY-MM-DD_M, YYYY-MM-DD_N, YYYY-MM-DD_HH:MM
    return new RegExp(`^${month}-\\d{2}(_.+)?$`).test(d);
  });
}

export interface PendingMember {
  id: string;
  name: string;
}

/** Membros que ainda não marcaram nada no mês, em ordem alfabética. */
export function getPendingAvailabilityMembers<T extends PendingMember>(
  members: T[],
  availability: Record<string, string[]>,
  month: string,
): T[] {
  return members
    .filter((m) => !hasMarkedAvailability(availability[m.id], month))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface AvailabilityReopen {
  /** Prazo da reabertura, no mesmo formato de parede da janela principal. */
  until?: string | null;
  /** Mês (YYYY-MM) ao qual a reabertura se refere. */
  month?: string | null;
}

export function isAvailabilityReopenActive(
  reopen: AvailabilityReopen | undefined | null,
  month: string,
  now = new Date(),
): boolean {
  if (!reopen?.until || !reopen?.month) return false;
  if (reopen.month !== month) return false;
  const until = parseAvailabilityWindowDate(reopen.until);
  return Boolean(until && now <= until);
}

export type AvailabilityEditReason =
  | 'admin'
  | 'window_open'
  | 'reopen_pending'
  | 'already_marked'
  | 'closed';

export interface AvailabilityEditDecision {
  allowed: boolean;
  reason: AvailabilityEditReason;
}

/**
 * Regra única de quem pode editar o apontamento de um mês:
 * - líder/admin: sempre (comportamento atual);
 * - janela aberta: todo membro;
 * - janela fechada + reabertura ativa para o mês: só quem ainda não marcou.
 *   Quem já marcou continua travado, e quem marca durante a reabertura
 *   passa a estar travado em seguida (marcou = não é mais pendente);
 * - janela fechada sem reabertura: ninguém (membro).
 */
export function canEditAvailability(input: {
  isAdmin: boolean;
  windowStart?: string | null;
  windowEnd?: string | null;
  reopen?: AvailabilityReopen | null;
  month: string;
  hasMarked: boolean;
  now?: Date;
}): AvailabilityEditDecision {
  const now = input.now ?? new Date();
  if (input.isAdmin) return { allowed: true, reason: 'admin' };

  if (
    getAvailabilityWindowState(input.windowStart, input.windowEnd, now) ===
    'open'
  ) {
    return { allowed: true, reason: 'window_open' };
  }

  if (isAvailabilityReopenActive(input.reopen, input.month, now)) {
    return input.hasMarked
      ? { allowed: false, reason: 'already_marked' }
      : { allowed: true, reason: 'reopen_pending' };
  }

  return { allowed: false, reason: 'closed' };
}

/**
 * Aviso de confirmação ao salvar: SOMENTE na reabertura para pendentes,
 * quando o próprio membro pendente salva (depois de salvar ele deixa de
 * ser pendente e a janela fecha para ele). Na janela normal o salvamento
 * é direto, sem aviso; líder/admin salvando (por si ou por outra pessoa)
 * também não recebe. Quem já marcou nem chega ao salvar (travado).
 */
export function requiresReopenSaveConfirmation(input: {
  decision: AvailabilityEditDecision;
  isAdmin: boolean;
  isOwnRecord: boolean;
}): boolean {
  return (
    !input.isAdmin &&
    input.isOwnRecord &&
    input.decision.allowed &&
    input.decision.reason === 'reopen_pending'
  );
}

export const REOPEN_SAVE_CONFIRM_TITLE = 'Fechar sua janela após salvar?';

export const REOPEN_SAVE_CONFIRM_MESSAGE =
  'Esta reabertura é só para quem ainda não tinha marcado. ' +
  'Ao salvar, a janela fecha para você e não será possível alterar o apontamento deste mês. ' +
  'Confira os dias antes de confirmar.';

export const DEFAULT_AVAILABILITY_CHARGE_TEMPLATE =
  'Olá, {primeiro_nome}! Você ainda não marcou sua indisponibilidade de {mes} no ministério {ministerio}. ' +
  'Entra no app, na aba de ausências, e marca os dias em que não poderá participar — ou marca o mês como disponível, se não tiver nenhuma ausência. ' +
  'Isso ajuda a liderança a montar a escala sem te colocar em um dia que você não pode. Obrigado!';

export interface AvailabilityCharge {
  userId: string;
  name: string;
  title: string;
  message: string;
}

/**
 * Monta a cobrança personalizada de cada pendente. Variáveis aceitas no
 * texto editável pelo líder: {nome}, {primeiro_nome}, {ministerio},
 * {mes} e {prazo}. Cada cobrança é individual (uma por pessoa).
 */
export function buildAvailabilityCharges(input: {
  pendingMembers: PendingMember[];
  template: string;
  ministryName: string;
  monthLabel: string;
  deadlineLabel?: string | null;
}): AvailabilityCharge[] {
  const template = input.template.trim() || DEFAULT_AVAILABILITY_CHARGE_TEMPLATE;
  return input.pendingMembers.map((member) => {
    const firstName = member.name.trim().split(/\s+/)[0] || member.name;
    const message = template
      .replaceAll('{primeiro_nome}', firstName)
      .replaceAll('{nome}', member.name)
      .replaceAll('{ministerio}', input.ministryName)
      .replaceAll('{mes}', input.monthLabel)
      .replaceAll('{prazo}', input.deadlineLabel || 'o quanto antes');
    return {
      userId: member.id,
      name: member.name,
      title: '⏳ Falta marcar sua indisponibilidade',
      message,
    };
  });
}
