import { beforeEach, describe, expect, it, vi } from 'vitest';

// Reprodução do relato de 28/12/2026: marcar 31/01/2027 de manhã com
// justificativa, salvar, e a marca não ficar no calendário nem no
// Relatório de Indisponibilidade, sem mensagem de sucesso nem de erro.
//
// Dois silêncios no caminho:
// 1. fetchMemberAvailabilityV2 lia TODAS as linhas do ministério sem
//    paginação. O PostgREST corta a resposta em 1000 linhas: com o
//    ministério crescendo, a linha recém-salva pode ficar fora da
//    leitura e some do calendário e do relatório (mesma fonte).
// 2. saveMemberAvailabilityV2 não conferia o resultado: se o banco
//    aceitasse a chamada sem persistir (ex.: RLS filtrando a escrita),
//    o salvamento "passava" e a tela tratava como sucesso.

const state = vi.hoisted(() => ({
  rows: [] as any[],
  persistInsert: true,
}));

vi.mock('../services/supabase/client', () => ({
  getSupabase: () => fakeSb,
}));

vi.mock('../services/supabase/notifications', () => ({
  sendNotificationSQL: vi.fn(async () => ({ success: true })),
}));

function makeBuilder(table: string) {
  const filters: Array<(row: any) => boolean> = [];
  let range: [number, number] | null = null;
  let op: 'select' | 'insert' | 'delete' = 'select';
  let insertRows: any[] = [];
  let deleteIds: string[] | null = null;

  const builder: any = {
    select: () => builder,
    eq: (col: string, val: any) => {
      filters.push((row) => row[col] === val);
      return builder;
    },
    gte: (col: string, val: any) => {
      filters.push((row) => row[col] >= val);
      return builder;
    },
    lt: (col: string, val: any) => {
      filters.push((row) => row[col] < val);
      return builder;
    },
    order: () => builder,
    range: (from: number, to: number) => {
      range = [from, to];
      return builder;
    },
    in: (_col: string, ids: string[]) => {
      deleteIds = ids;
      return builder;
    },
    insert: (rows: any[]) => {
      op = 'insert';
      insertRows = rows;
      return builder;
    },
    delete: () => {
      op = 'delete';
      return builder;
    },
    maybeSingle: async () => {
      if (table === 'profiles') return { data: { is_admin: true, is_super_admin: false } };
      if (table === 'ministry_members') return { data: { role: 'admin' } };
      if (table === 'organization_ministries') return { data: {} };
      return { data: null };
    },
    then: (resolve: any, reject: any) => {
      try {
        if (op === 'insert') {
          if (state.persistInsert) {
            insertRows.forEach((row, i) =>
              state.rows.push({ id: `new-${state.rows.length}-${i}`, ...row }),
            );
          }
          return resolve({ data: null, error: null });
        }
        if (op === 'delete') {
          state.rows = state.rows.filter((row) => !(deleteIds || []).includes(row.id));
          return resolve({ data: null, error: null });
        }
        let data = state.rows.filter((row) => filters.every((f) => f(row)));
        // PostgREST: sem range, a resposta é cortada em 1000 linhas.
        data = range ? data.slice(range[0], range[1] + 1) : data.slice(0, 1000);
        return resolve({ data, error: null });
      } catch (e) {
        return reject(e);
      }
    },
  };
  return builder;
}

const fakeSb: any = {
  auth: { getUser: async () => ({ data: { user: { id: 'anderson' } } }) },
  from: (table: string) => makeBuilder(table),
};

import {
  fetchMemberAvailabilityV2,
  saveMemberAvailabilityV2,
} from '../services/supabase/availability';

const ORG = 'org-1';
const MINISTRY = 'ministry-1';

beforeEach(() => {
  state.rows = [];
  state.persistInsert = true;
});

describe('fetchMemberAvailabilityV2 com ministério grande', () => {
  it('encontra a marca de 31/01 de manhã mesmo com mais de 1000 linhas no ministério', async () => {
    // 1000 linhas antigas de outros membros/meses + a marca nova no fim.
    for (let i = 0; i < 1000; i += 1) {
      state.rows.push({
        id: `old-${i}`,
        organization_id: ORG,
        ministry_id: MINISTRY,
        user_id: `membro-${i % 49}`,
        available_date: '2026-12-10',
        note: null,
      });
    }
    state.rows.push(
      {
        id: 'nota-jan',
        organization_id: ORG,
        ministry_id: MINISTRY,
        user_id: 'anderson',
        available_date: '2027-01-01',
        note: 'NOTE:compromisso de família',
      },
      {
        id: 'dia31-manha',
        organization_id: ORG,
        ministry_id: MINISTRY,
        user_id: 'anderson',
        available_date: '2027-01-31',
        note: 'M',
      },
    );

    const { availability, notes } = await fetchMemberAvailabilityV2(MINISTRY, ORG);

    expect(availability['anderson']).toContain('2027-01-31_M');
    expect(notes['anderson_2027-01-00']).toBe('compromisso de família');
  });
});

describe('saveMemberAvailabilityV2 sem confirmação do banco', () => {
  it('lança erro em vez de fingir sucesso quando a escrita não persiste', async () => {
    state.persistInsert = false;

    await expect(
      saveMemberAvailabilityV2(
        ORG,
        MINISTRY,
        'anderson',
        ['2027-01-31_M'],
        { '2027-01-00': 'compromisso de família' },
        '2027-01',
      ),
    ).rejects.toThrow(/não foi confirmado/i);
  });

  it('salva 31/01 de manhã com justificativa e confirma a persistência', async () => {
    await saveMemberAvailabilityV2(
      ORG,
      MINISTRY,
      'anderson',
      ['2027-01-31_M'],
      { '2027-01-00': 'compromisso de família' },
      '2027-01',
    );

    const saved = state.rows.map((r) => `${r.available_date}|${r.note || ''}`).sort();
    expect(saved).toEqual([
      '2027-01-01|NOTE:compromisso de família',
      '2027-01-31|M',
    ]);
  });
});
