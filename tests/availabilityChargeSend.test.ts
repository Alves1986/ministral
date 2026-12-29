import { describe, expect, it } from 'vitest';
import { sendChargesWithConcurrency } from '../utils/availabilityChargeSend';

const charges = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ name: `Membro ${i + 1}`, userId: `u${i + 1}` }));

describe('sendChargesWithConcurrency (cobrança de quem não marcou)', () => {
  it('não envia um a um em sequência: roda em paralelo com teto de concorrência', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const started: string[] = [];

    const result = await sendChargesWithConcurrency(charges(12), async (charge) => {
      started.push(charge.userId);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 20));
      inFlight -= 1;
      return true;
    });

    // Antes era for+await: maxInFlight === 1 e 12 envios demoravam 12x o tempo de um.
    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(5);
    expect(result.sent).toBe(12);
    expect(result.failed).toEqual([]);
    expect(new Set(started).size).toBe(12); // ninguém recebe duas vezes
  });

  it('reporta progresso a cada destinatário concluído', async () => {
    const progress: Array<{ done: number; total: number; sent: number }> = [];

    await sendChargesWithConcurrency(
      charges(4),
      async () => true,
      { onProgress: (p) => progress.push({ done: p.done, total: p.total, sent: p.sent }) },
    );

    expect(progress.map((p) => p.done)).toEqual([1, 2, 3, 4]);
    expect(progress.every((p) => p.total === 4)).toBe(true);
    expect(progress[3].sent).toBe(4);
  });

  it('falha de um destinatário não trava os outros e o nome volta na lista', async () => {
    const result = await sendChargesWithConcurrency(charges(5), async (charge) => {
      if (charge.userId === 'u2') return false;
      if (charge.userId === 'u4') throw new Error('push fora do ar');
      return true;
    });

    expect(result.sent).toBe(3);
    expect(result.failed).toEqual(['Membro 2', 'Membro 4']);
  });

  it('lista vazia não chama o envio', async () => {
    let calls = 0;
    const result = await sendChargesWithConcurrency([], async () => {
      calls += 1;
      return true;
    });
    expect(calls).toBe(0);
    expect(result).toEqual({ sent: 0, failed: [] });
  });
});
