import { describe, expect, it } from 'vitest';
import {
  formatAvailabilityWallTime,
  fromAvailabilityWindowInput,
  getAvailabilityDeadlineInfo,
  getAvailabilityWindowState,
  isAvailabilityWindowOpen,
  parseAvailabilityWindowDate,
  toAvailabilityWindowInput,
} from '../utils/availabilityWindow';

// Horários digitados pelo Anderson: abre 10/12/2026 10:00, fecha 14/12/2026 23:59
// (horário de parede em America/Sao_Paulo, UTC-3).
const START = '2026-12-10T10:00:00.000Z';
const END = '2026-12-14T23:59:00.000Z';

describe('ida e volta do salvamento', () => {
  it('preserva 10:00 e 23:59 ao salvar e recarregar', () => {
    expect(fromAvailabilityWindowInput('2026-12-10T10:00')).toBe(START);
    expect(fromAvailabilityWindowInput('2026-12-14T23:59')).toBe(END);
    expect(toAvailabilityWindowInput(START)).toBe('2026-12-10T10:00');
    expect(toAvailabilityWindowInput(END)).toBe('2026-12-14T23:59');
    // Como o PostgREST devolve timestamptz:
    expect(toAvailabilityWindowInput('2026-12-10T10:00:00+00:00')).toBe(
      '2026-12-10T10:00',
    );
    expect(toAvailabilityWindowInput('2026-12-14T23:59:00+00:00')).toBe(
      '2026-12-14T23:59',
    );
  });

  it('valor só com data (coluna DATE antiga) volta 00:00 — sintoma do bug', () => {
    expect(toAvailabilityWindowInput('2026-12-10')).toBe('2026-12-10T00:00');
  });
});

describe('estado da janela em America/Sao_Paulo', () => {
  it('antes da abertura, dentro e depois do fechamento', () => {
    // 10/12 09:59 em Brasília = 12:59Z
    expect(getAvailabilityWindowState(START, END, new Date('2026-12-10T12:59:00Z'))).toBe('not_started');
    // 12/12 22:43 em Brasília = 13/12 01:43Z
    expect(getAvailabilityWindowState(START, END, new Date('2026-12-13T01:43:00Z'))).toBe('open');
    expect(isAvailabilityWindowOpen(START, END, new Date('2026-12-13T01:43:00Z'))).toBe(true);
    // 15/12 00:00 em Brasília = 03:00Z, um minuto após fechar 23:59
    expect(getAvailabilityWindowState(START, END, new Date('2026-12-15T03:00:00Z'))).toBe('closed');
  });

  it('21:00 digitado é 21:00 em Brasília, não 18:00', () => {
    const end = parseAvailabilityWindowDate('2026-12-13T21:00:00.000Z');
    expect(end?.toISOString()).toBe('2026-12-14T00:00:00.000Z');
    expect(formatAvailabilityWallTime('2026-12-13T21:00:00.000Z')).toBe('21:00');
  });

  it('só fechamento vencido não conta como aberto', () => {
    expect(
      getAvailabilityWindowState(undefined, '2026-12-01T21:00:00.000Z', new Date('2026-12-13T01:43:00Z')),
    ).toBe('closed');
    expect(getAvailabilityWindowState(undefined, undefined, new Date())).toBe('open');
    expect(
      getAvailabilityWindowState('1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z', new Date()),
    ).toBe('closed');
  });
});

describe('texto do prazo', () => {
  it('fechando amanhã às 21:00, visto hoje às 22:43, diz "amanhã"', () => {
    const now = new Date('2026-12-13T01:43:00Z'); // 12/12 22:43 em Brasília
    const info = getAvailabilityDeadlineInfo('2026-12-13T21:00:00.000Z', now);
    expect(info?.expired).toBe(false);
    expect(info?.text).toBe('Atenção: o prazo encerra amanhã às 21:00!');
  });

  it('fechando hoje diz "hoje"; daqui a dias mostra a data', () => {
    const now = new Date('2026-12-13T01:43:00Z');
    expect(getAvailabilityDeadlineInfo('2026-12-12T23:59:00.000Z', now)?.text).toBe(
      'Atenção: o prazo encerra hoje às 23:59!',
    );
    expect(getAvailabilityDeadlineInfo(END, now)?.text).toContain('14/12 às 23:59');
    expect(getAvailabilityDeadlineInfo('2026-12-12T21:00:00.000Z', now)).toEqual({
      expired: true,
      isUrgent: false,
      text: 'Prazo encerrado',
    });
  });
});
