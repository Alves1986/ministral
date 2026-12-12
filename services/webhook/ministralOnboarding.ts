// services/webhook/ministralOnboarding.ts
// Disparo do evento `church.registered` para o receptor de onboarding (WA-AKG).
//
// IMPORTANTE: este módulo roda SOMENTE no servidor (rota api/hooks/church-registered).
// O segredo MINISTRAL_WEBHOOK_SECRET nunca pode ir para o navegador nem usar
// prefixo VITE_/NEXT_PUBLIC_ — o repositório é público e o bundle do cliente
// é visível para qualquer visitante.
//
// Contrato: ver docs/MINISTRAL-WEBHOOK-ONBOARDING.md

import { createHmac } from 'node:crypto';

export const DEFAULT_MINISTRAL_WEBHOOK_URL =
  'https://193-122-242-201.sslip.io/api/hooks/ministral';

export interface ChurchRegisteredInput {
  churchId: string;
  churchName: string;
  city?: string | null;
  state?: string | null;
  ownerName: string;
  ownerEmail: string;
  ownerWhatsapp?: string | null;
  whatsappOptIn?: boolean;
  plan?: string | null;
  trialEndsAt?: string | null;
  source?: string | null;
  test?: boolean;
  eventId?: string;
  occurredAt?: string;
}

export interface ChurchRegisteredPayload {
  event: 'church.registered';
  event_id: string;
  occurred_at: string;
  test: boolean;
  data: {
    church_id: string;
    church_name: string;
    city: string | null;
    state: string | null;
    owner: {
      name: string;
      email: string;
      whatsapp: string | null;
      whatsapp_opt_in: boolean;
    };
    plan: string | null;
    trial_ends_at: string | null;
    source: string | null;
  };
}

/**
 * Normaliza um WhatsApp brasileiro para E.164 (+55DDNNNNNNNNN).
 * Aceita "(42) 99999-9999", "42999999999" ou já com DDI "5542999999999".
 * Retorna null se não der para confiar no número.
 */
export function normalizeWhatsappE164(raw?: string | null): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 || digits.length === 13) {
    return digits.startsWith('55') ? `+${digits}` : null;
  }
  if (digits.length === 10 || digits.length === 11) {
    return `+55${digits}`;
  }
  return null;
}

/**
 * event_id determinístico por organização: o mesmo cadastro sempre gera o
 * mesmo event_id, então retries e disparos duplicados são deduplicados pelo
 * receptor. Eventos de teste recebem um id próprio passado pelo chamador.
 */
export function churchRegisteredEventId(churchId: string): string {
  return `evt_${churchId}`;
}

export function buildChurchRegisteredPayload(
  input: ChurchRegisteredInput,
): ChurchRegisteredPayload {
  const whatsapp = normalizeWhatsappE164(input.ownerWhatsapp);
  return {
    event: 'church.registered',
    event_id: input.eventId || churchRegisteredEventId(input.churchId),
    occurred_at: input.occurredAt || new Date().toISOString(),
    test: Boolean(input.test),
    data: {
      church_id: input.churchId,
      church_name: input.churchName,
      city: input.city || null,
      state: input.state || null,
      owner: {
        name: input.ownerName,
        email: input.ownerEmail,
        whatsapp,
        // Sem número válido não há opt-in possível.
        whatsapp_opt_in: Boolean(input.whatsappOptIn) && whatsapp !== null,
      },
      plan: input.plan || null,
      trial_ends_at: input.trialEndsAt || null,
      source: input.source || null,
    },
  };
}

/** Assinatura do corpo cru: `sha256=<hex do HMAC-SHA256>`. */
export function signWebhookBody(rawBody: string, secret: string): string {
  const hex = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  return `sha256=${hex}`;
}

export interface DeliverWebhookOptions {
  url: string;
  secret: string;
  payload: ChurchRegisteredPayload;
  /** Atrasos antes de cada tentativa (ms). O primeiro costuma ser 0. */
  retryDelaysMs?: number[];
  timeoutMs?: number;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  nowFn?: () => number;
}

export interface DeliverWebhookResult {
  delivered: boolean;
  attempts: number;
  status: number | null;
  error: string | null;
}

/**
 * Entrega o webhook com timeout por tentativa e retries curtos.
 *
 * Limitação conhecida: a função serverless da Vercel tem maxDuration de 30s
 * (vercel.json), então não dá para fazer o backoff longo da spec
 * (1min/5min/30min/2h) dentro da requisição. As tentativas aqui são
 * imediatas e espaçadas em segundos; se o receptor ficar fora por mais tempo,
 * o evento não é entregue nesta chamada — mas como o event_id é
 * determinístico por organização, um novo disparo (manual ou futuro outbox
 * com fila) não duplica o onboarding no receptor.
 */
export async function deliverChurchRegisteredWebhook(
  options: DeliverWebhookOptions,
): Promise<DeliverWebhookResult> {
  const {
    url,
    secret,
    payload,
    retryDelaysMs = [0, 3000, 8000],
    timeoutMs = 5000,
    fetchFn = fetch,
    sleepFn = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
    nowFn = () => Date.now(),
  } = options;

  const rawBody = JSON.stringify(payload);
  let lastStatus: number | null = null;
  let lastError: string | null = null;

  for (let attempt = 0; attempt < retryDelaysMs.length; attempt += 1) {
    const delay = retryDelaysMs[attempt];
    if (delay > 0) {
      await sleepFn(delay);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFn(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Ministral-Event': payload.event,
          'X-Ministral-Timestamp': String(Math.floor(nowFn() / 1000)),
          'X-Ministral-Signature': signWebhookBody(rawBody, secret),
        },
        body: rawBody,
        signal: controller.signal,
      });
      lastStatus = response.status;
      if (response.status >= 200 && response.status < 300) {
        return { delivered: true, attempts: attempt + 1, status: lastStatus, error: null };
      }
      lastError = `Receptor respondeu HTTP ${response.status}`;
      // 4xx (exceto 408/429) é erro de contrato/assinatura: repetir não ajuda.
      if (
        response.status >= 400 &&
        response.status < 500 &&
        response.status !== 408 &&
        response.status !== 429
      ) {
        return { delivered: false, attempts: attempt + 1, status: lastStatus, error: lastError };
      }
    } catch (err: unknown) {
      lastStatus = null;
      lastError = err instanceof Error ? err.message : 'Falha de rede ao entregar webhook.';
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    delivered: false,
    attempts: retryDelaysMs.length,
    status: lastStatus,
    error: lastError,
  };
}
