/**
 * Envio da cobrança de quem não marcou ausência.
 *
 * Cada destinatário custa uma invocação da Edge Function de push
 * (auth + checagens + queries + webpush) mais o insert do aviso no app.
 * Enviar um a um em sequência fazia o total demorar N vezes o tempo de
 * um envio, com a tela só mostrando "Enviando…". Aqui os envios rodam
 * em paralelo com teto de concorrência e progresso por destinatário,
 * sem duplicar ninguém e sem uma falha travar as demais.
 */

export interface ChargeSendProgress {
  done: number;
  total: number;
  sent: number;
  failed: string[];
}

export const CHARGE_SEND_CONCURRENCY = 5;

export async function sendChargesWithConcurrency<T extends { name: string }>(
  charges: T[],
  sendOne: (charge: T) => Promise<boolean>,
  options?: {
    concurrency?: number;
    onProgress?: (progress: ChargeSendProgress) => void;
  },
): Promise<{ sent: number; failed: string[] }> {
  const total = charges.length;
  const concurrency = Math.max(1, Math.min(options?.concurrency ?? CHARGE_SEND_CONCURRENCY, total || 1));
  const failedByIndex = new Map<number, string>();
  let sent = 0;
  let done = 0;
  let nextIndex = 0;

  const worker = async () => {
    while (nextIndex < total) {
      const index = nextIndex;
      nextIndex += 1;
      const charge = charges[index];
      let ok = false;
      try {
        ok = await sendOne(charge);
      } catch {
        ok = false;
      }
      if (ok) sent += 1;
      else failedByIndex.set(index, charge.name);
      done += 1;
      options?.onProgress?.({
        done,
        total,
        sent,
        failed: [...failedByIndex.entries()].sort((a, b) => a[0] - b[0]).map(([, name]) => name),
      });
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  return {
    sent,
    failed: [...failedByIndex.entries()].sort((a, b) => a[0] - b[0]).map(([, name]) => name),
  };
}
