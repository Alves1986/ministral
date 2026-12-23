import { describe, expect, it } from 'vitest';
import {
  buildAvailabilityCharges,
  canEditAvailability,
  getPendingAvailabilityMembers,
  hasMarkedAvailability,
  isAvailabilityReopenActive,
  requiresReopenSaveConfirmation,
} from '../utils/availabilityPending';

// Janela de janeiro/2027: abre 01/12/2026, fecha 20/12/2026 às 21h (parede SP)
const windowStart = '2026-12-01T00:00:00.000Z';
const windowEnd = '2026-12-20T21:00:00.000Z';
const month = '2027-01';
// Reabertura só para pendentes até 23/12/2026 às 23:59 (parede SP)
const reopen = { until: '2026-12-23T23:59:00.000Z', month };
// 22/12/2026 12h em São Paulo = 15h UTC: janela fechada, reabertura ativa
const afterClose = new Date('2026-12-22T15:00:00.000Z');

describe('hasMarkedAvailability', () => {
  it('FREE (sem ausências), BLK e dia marcado contam como já marcou', () => {
    expect(hasMarkedAvailability(['2027-01-FREE'], month)).toBe(true);
    expect(hasMarkedAvailability(['2027-01-BLK'], month)).toBe(true);
    expect(hasMarkedAvailability(['2027-01-05'], month)).toBe(true);
    expect(hasMarkedAvailability(['2027-01-05_M'], month)).toBe(true);
    expect(hasMarkedAvailability(['2027-01-05_19:00'], month)).toBe(true);
  });

  it('sem marca no mês é pendente, inclusive quem só marcou outro mês', () => {
    expect(hasMarkedAvailability([], month)).toBe(false);
    expect(hasMarkedAvailability(undefined, month)).toBe(false);
    expect(hasMarkedAvailability(['2026-12-FREE', '2026-12-10'], month)).toBe(false);
  });
});

describe('getPendingAvailabilityMembers', () => {
  it('lista só quem não marcou, em ordem alfabética', () => {
    const members = [
      { id: '1', name: 'Carlos' },
      { id: '2', name: 'Ana' },
      { id: '3', name: 'Bruno' },
    ];
    const availability = {
      '1': ['2027-01-05'],
      '3': ['2027-01-FREE'],
    };
    expect(getPendingAvailabilityMembers(members, availability, month)).toEqual([
      { id: '2', name: 'Ana' },
    ]);
  });
});

describe('canEditAvailability', () => {
  const base = { isAdmin: false, windowStart, windowEnd, month, now: afterClose };

  it('pendente consegue marcar com a reabertura ativa após o prazo', () => {
    expect(canEditAvailability({ ...base, reopen, hasMarked: false })).toEqual({
      allowed: true,
      reason: 'reopen_pending',
    });
  });

  it('quem já marcou não edita durante a reabertura', () => {
    expect(canEditAvailability({ ...base, reopen, hasMarked: true })).toEqual({
      allowed: false,
      reason: 'already_marked',
    });
  });

  it('sem reabertura, prazo fechado bloqueia pendente e quem já marcou', () => {
    expect(canEditAvailability({ ...base, hasMarked: false }).allowed).toBe(false);
    expect(canEditAvailability({ ...base, hasMarked: true }).allowed).toBe(false);
  });

  it('reabertura vencida ou de outro mês não libera', () => {
    expect(
      canEditAvailability({
        ...base,
        reopen: { until: '2026-12-21T23:59:00.000Z', month },
        hasMarked: false,
      }).allowed,
    ).toBe(false);
    expect(
      canEditAvailability({
        ...base,
        reopen: { until: reopen.until, month: '2027-02' },
        hasMarked: false,
      }).allowed,
    ).toBe(false);
  });

  it('janela aberta libera todo membro e líder edita sempre', () => {
    const duringWindow = new Date('2026-12-10T15:00:00.000Z');
    expect(
      canEditAvailability({ ...base, now: duringWindow, hasMarked: true }).allowed,
    ).toBe(true);
    expect(canEditAvailability({ ...base, isAdmin: true, hasMarked: true })).toEqual({
      allowed: true,
      reason: 'admin',
    });
  });

  it('isAvailabilityReopenActive respeita mês e prazo', () => {
    expect(isAvailabilityReopenActive(reopen, month, afterClose)).toBe(true);
    expect(isAvailabilityReopenActive(reopen, '2027-02', afterClose)).toBe(false);
    expect(isAvailabilityReopenActive(null, month, afterClose)).toBe(false);
  });
});

describe('buildAvailabilityCharges', () => {
  it('personaliza nome, ministério, mês e prazo por pendente', () => {
    const charges = buildAvailabilityCharges({
      pendingMembers: [
        { id: '2', name: 'Ana Souza' },
        { id: '4', name: 'Pedro Lima' },
      ],
      template:
        'Oi {primeiro_nome} ({nome}), falta sua indisponibilidade de {mes} no {ministerio} até {prazo}.',
      ministryName: 'Louvor',
      monthLabel: 'janeiro de 2027',
      deadlineLabel: '23/12 às 23:59',
    });
    expect(charges).toHaveLength(2);
    expect(charges[0].userId).toBe('2');
    expect(charges[0].message).toBe(
      'Oi Ana (Ana Souza), falta sua indisponibilidade de janeiro de 2027 no Louvor até 23/12 às 23:59.',
    );
    expect(charges[1].message).toContain('Oi Pedro (Pedro Lima)');
    // Individual: a mensagem de um não cita o outro
    expect(charges[0].message).not.toContain('Pedro');
  });

  it('texto vazio usa o modelo padrão personalizado', () => {
    const [charge] = buildAvailabilityCharges({
      pendingMembers: [{ id: '2', name: 'Ana Souza' }],
      template: '  ',
      ministryName: 'Louvor',
      monthLabel: 'janeiro de 2027',
    });
    expect(charge.message).toContain('Olá, Ana!');
    expect(charge.message).toContain('janeiro de 2027');
  });
});

describe('requiresReopenSaveConfirmation', () => {
  const base = { isAdmin: false, windowStart, windowEnd, month, now: afterClose };

  it('exige confirmação só do próprio membro pendente na reabertura', () => {
    const decision = canEditAvailability({ ...base, reopen, hasMarked: false });
    expect(decision.reason).toBe('reopen_pending');
    expect(
      requiresReopenSaveConfirmation({ decision, isAdmin: false, isOwnRecord: true }),
    ).toBe(true);
  });

  it('janela normal salva direto, sem confirmação', () => {
    const duringWindow = new Date('2026-12-10T15:00:00.000Z');
    const decision = canEditAvailability({
      ...base,
      now: duringWindow,
      reopen,
      hasMarked: false,
    });
    expect(decision.reason).toBe('window_open');
    expect(
      requiresReopenSaveConfirmation({ decision, isAdmin: false, isOwnRecord: true }),
    ).toBe(false);
  });

  it('líder/admin não recebe o aviso, nem salvando por outra pessoa', () => {
    const adminDecision = canEditAvailability({
      ...base,
      isAdmin: true,
      reopen,
      hasMarked: false,
    });
    expect(
      requiresReopenSaveConfirmation({
        decision: adminDecision,
        isAdmin: true,
        isOwnRecord: false,
      }),
    ).toBe(false);
    expect(
      requiresReopenSaveConfirmation({
        decision: adminDecision,
        isAdmin: true,
        isOwnRecord: true,
      }),
    ).toBe(false);
    // Registro de outra pessoa nunca pede a confirmação do membro pendente
    const reopenDecision = canEditAvailability({ ...base, reopen, hasMarked: false });
    expect(
      requiresReopenSaveConfirmation({
        decision: reopenDecision,
        isAdmin: false,
        isOwnRecord: false,
      }),
    ).toBe(false);
  });

  it('quem já marcou nem chega ao salvar (sem confirmação, travado)', () => {
    const decision = canEditAvailability({ ...base, reopen, hasMarked: true });
    expect(decision).toEqual({ allowed: false, reason: 'already_marked' });
    expect(
      requiresReopenSaveConfirmation({ decision, isAdmin: false, isOwnRecord: true }),
    ).toBe(false);
  });
});
