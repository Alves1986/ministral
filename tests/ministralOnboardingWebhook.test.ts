import { describe, it, expect, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import {
  buildChurchRegisteredPayload,
  churchRegisteredEventId,
  deliverChurchRegisteredWebhook,
  normalizeWhatsappE164,
  signWebhookBody,
} from '../services/webhook/ministralOnboarding';

describe('normalizeWhatsappE164', () => {
  it('normaliza número brasileiro formatado', () => {
    expect(normalizeWhatsappE164('(42) 99999-9999')).toBe('+5542999999999');
    expect(normalizeWhatsappE164('(42) 3333-4444')).toBe('+554233334444');
  });

  it('aceita número já com DDI 55', () => {
    expect(normalizeWhatsappE164('5542999999999')).toBe('+5542999999999');
    expect(normalizeWhatsappE164('+55 42 99999-9999')).toBe('+5542999999999');
  });

  it('retorna null para número inválido ou ausente', () => {
    expect(normalizeWhatsappE164('')).toBeNull();
    expect(normalizeWhatsappE164(null)).toBeNull();
    expect(normalizeWhatsappE164('99999')).toBeNull();
    expect(normalizeWhatsappE164('123456789012')).toBeNull();
  });
});

describe('buildChurchRegisteredPayload', () => {
  it('monta o payload no contrato da spec com event_id determinístico', () => {
    const payload = buildChurchRegisteredPayload({
      churchId: 'org-123',
      churchName: 'Igreja Exemplo',
      ownerName: 'Maria',
      ownerEmail: 'maria@exemplo.com',
      ownerWhatsapp: '(42) 99999-9999',
      whatsappOptIn: false,
      plan: 'enterprise_trial',
      trialEndsAt: '2027-03-12T13:00:00.000Z',
      source: 'vendas.ministral.app',
      occurredAt: '2026-12-12T13:00:00.000Z',
    });

    expect(payload.event).toBe('church.registered');
    expect(payload.event_id).toBe('evt_org-123');
    expect(payload.event_id).toBe(churchRegisteredEventId('org-123'));
    expect(payload.test).toBe(false);
    expect(payload.data.church_id).toBe('org-123');
    expect(payload.data.city).toBeNull();
    expect(payload.data.state).toBeNull();
    expect(payload.data.owner.whatsapp).toBe('+5542999999999');
    expect(payload.data.owner.whatsapp_opt_in).toBe(false);
    expect(payload.data.plan).toBe('enterprise_trial');
    expect(payload.data.trial_ends_at).toBe('2027-03-12T13:00:00.000Z');
  });

  it('com consentimento marcado e WhatsApp válido, opt-in é true', () => {
    const payload = buildChurchRegisteredPayload({
      churchId: 'org-42',
      churchName: 'Igreja Consentiu',
      ownerName: 'Ana',
      ownerEmail: 'ana@exemplo.com',
      ownerWhatsapp: '(42) 99999-9999',
      whatsappOptIn: true,
    });
    expect(payload.data.owner.whatsapp).toBe('+5542999999999');
    expect(payload.data.owner.whatsapp_opt_in).toBe(true);
  });

  it('sem WhatsApp válido, whatsapp é null e opt-in é false', () => {
    const payload = buildChurchRegisteredPayload({
      churchId: 'org-9',
      churchName: 'Igreja Sem Zap',
      ownerName: 'João',
      ownerEmail: 'joao@exemplo.com',
      ownerWhatsapp: '123',
      whatsappOptIn: true,
    });
    expect(payload.data.owner.whatsapp).toBeNull();
    expect(payload.data.owner.whatsapp_opt_in).toBe(false);
  });
});

describe('signWebhookBody', () => {
  it('gera sha256=<HMAC-SHA256 hex do corpo cru>', () => {
    const body = '{"event":"church.registered"}';
    const expected =
      'sha256=' + createHmac('sha256', 'segredo-de-teste').update(body, 'utf8').digest('hex');
    expect(signWebhookBody(body, 'segredo-de-teste')).toBe(expected);
  });
});

describe('deliverChurchRegisteredWebhook', () => {
  const payload = buildChurchRegisteredPayload({
    churchId: 'org-123',
    churchName: 'Igreja Exemplo',
    ownerName: 'Maria',
    ownerEmail: 'maria@exemplo.com',
    ownerWhatsapp: '(42) 99999-9999',
  });

  it('entrega com headers da spec e assinatura do corpo enviado', async () => {
    const fetchFn = vi.fn(async () => new Response('{}', { status: 202 }));
    const result = await deliverChurchRegisteredWebhook({
      url: 'https://receptor.exemplo/api/hooks/ministral',
      secret: 'segredo-de-teste',
      payload,
      retryDelaysMs: [0],
      fetchFn: fetchFn as any,
      nowFn: () => 1_700_000_000_000,
    });

    expect(result.delivered).toBe(true);
    expect(result.attempts).toBe(1);
    const [, init] = fetchFn.mock.calls[0] as any[];
    expect(init.headers['X-Ministral-Event']).toBe('church.registered');
    expect(init.headers['X-Ministral-Timestamp']).toBe('1700000000');
    expect(init.headers['X-Ministral-Signature']).toBe(
      signWebhookBody(init.body, 'segredo-de-teste'),
    );
    expect(JSON.parse(init.body).event_id).toBe('evt_org-123');
  });

  it('repete em erro 5xx reusando o mesmo event_id e entrega na 2ª tentativa', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response('erro', { status: 500 }))
      .mockResolvedValueOnce(new Response('{}', { status: 202 }));
    const sleepFn = vi.fn(async () => {});
    const result = await deliverChurchRegisteredWebhook({
      url: 'https://receptor.exemplo/api/hooks/ministral',
      secret: 'segredo-de-teste',
      payload,
      retryDelaysMs: [0, 3000],
      fetchFn: fetchFn as any,
      sleepFn,
    });

    expect(result.delivered).toBe(true);
    expect(result.attempts).toBe(2);
    expect(sleepFn).toHaveBeenCalledWith(3000);
    const bodies = fetchFn.mock.calls.map((call: any[]) => JSON.parse(call[1].body).event_id);
    expect(bodies).toEqual(['evt_org-123', 'evt_org-123']);
  });

  it('não repete em erro 401 (assinatura/contrato)', async () => {
    const fetchFn = vi.fn(async () => new Response('unauthorized', { status: 401 }));
    const result = await deliverChurchRegisteredWebhook({
      url: 'https://receptor.exemplo/api/hooks/ministral',
      secret: 'segredo-de-teste',
      payload,
      retryDelaysMs: [0, 3000, 8000],
      fetchFn: fetchFn as any,
      sleepFn: async () => {},
    });

    expect(result.delivered).toBe(false);
    expect(result.attempts).toBe(1);
    expect(result.status).toBe(401);
  });

  it('desiste após esgotar as tentativas em falha de rede', async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error('network down');
    });
    const result = await deliverChurchRegisteredWebhook({
      url: 'https://receptor.exemplo/api/hooks/ministral',
      secret: 'segredo-de-teste',
      payload,
      retryDelaysMs: [0, 10, 10],
      fetchFn: fetchFn as any,
      sleepFn: async () => {},
    });

    expect(result.delivered).toBe(false);
    expect(result.attempts).toBe(3);
    expect(result.error).toContain('network down');
  });
});
