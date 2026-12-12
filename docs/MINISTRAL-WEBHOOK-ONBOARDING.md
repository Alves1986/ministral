# Webhook de onboarding — `church.registered`

Quando uma igreja nova se cadastra, o Ministral avisa o receptor de
onboarding (WA-AKG), que coloca o cadastro numa fila para boas-vindas no
WhatsApp e oferta da reunião de implantação.

## Como funciona

1. O cadastro acontece no navegador (`registerNewOrganization` em
   `services/supabase/auth.ts`): Supabase `signUp` + RPC `setup_new_tenant` +
   ativação do trial Enterprise de 3 meses.
2. Ao concluir, o navegador chama `POST /api/hooks/church-registered`
   autenticado com o JWT da sessão recém-criada, **sem aguardar a resposta**
   (fire-and-forget com `keepalive`). Se qualquer coisa falhar, o cadastro
   já está feito e nada quebra para a igreja.
3. A rota de servidor valida a sessão, lê perfil e organização do banco
   (os dados do payload **não** vêm do navegador), monta o evento, assina
   com HMAC-SHA256 e entrega ao receptor.

O segredo fica só no servidor porque o repositório é público e qualquer
variável `VITE_*` iria parar no bundle do navegador.

## Contrato com o receptor

- `POST https://193-122-242-201.sslip.io/api/hooks/ministral`
  (sobrescrevível com `MINISTRAL_WEBHOOK_URL`)
- Headers: `X-Ministral-Event: church.registered`,
  `X-Ministral-Timestamp: <unix segundos>`,
  `X-Ministral-Signature: sha256=<HMAC-SHA256 do corpo cru>`
- Payload: `event`, `event_id`, `occurred_at`, `test` e
  `data { church_id, church_name, city, state, owner { name, email,
  whatsapp, whatsapp_opt_in }, plan, trial_ends_at, source }`
- `event_id` é determinístico por organização (`evt_<organization_id>`):
  retries e disparos duplicados são deduplicados pelo receptor.
- Timeout de 5s por tentativa; qualquer 2xx é sucesso. Erro 4xx (exceto
  408/429) não é repetido, porque indica problema de contrato/assinatura.

### Limitação de retry

A função serverless tem `maxDuration` de 30s (`vercel.json`), então o
backoff longo (1min/5min/30min/2h) não cabe dentro da requisição. As
tentativas atuais são imediata, +3s e +8s. Se o receptor ficar fora por
mais tempo, aquele disparo se perde (fica registrado em log), mas o dono da
organização pode re-disparar com segurança em até 7 dias do cadastro —
o `event_id` igual evita onboarding duplicado. Um outbox com fila/cron é a
evolução natural se o volume justificar.

## Dados que o cadastro coleta hoje

- WhatsApp do admin: **sim, obrigatório** no formulário. Vai normalizado
  para E.164 (`+55...`) no payload.
- `whatsapp_opt_in`: vai **`false`** por enquanto. O formulário coleta o
  número, mas não tem checkbox de consentimento para contato de onboarding;
  não fabricamos consentimento. Para o primeiro contato poder ser por
  WhatsApp com opt-in, adicionar o checkbox no cadastro e passar `true`.
- Cidade/estado da igreja: o cadastro não coleta; vão `null`.
- `plan`: `enterprise_trial` quando a organização está no trial Enterprise;
  `trial_ends_at` é o valor real gravado na organização.

## Variáveis de ambiente (Vercel, somente servidor)

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `MINISTRAL_WEBHOOK_SECRET` | sim | Mesmo valor do receptor (`~/WA-AKG/.env` no servidor Oracle). Sem ela, a rota responde 503 e nada é disparado. |
| `MINISTRAL_WEBHOOK_URL` | não | Sobrescreve a URL do receptor. |

A rota também usa as variáveis Supabase já existentes
(`SUPABASE_URL`/`VITE_SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` de
preferência, como `api/email/send.ts`).

## Enviar um evento de teste

Sem criar igreja falsa: logado como super admin no Ministral, pegue o token
da sessão (DevTools → Application → Local Storage → chave do Supabase →
`access_token`) e rode:

```bash
curl -X POST https://ministral.app/api/hooks/church-registered \
  -H "Authorization: Bearer <ACCESS_TOKEN_DO_SUPER_ADMIN>" \
  -H "Content-Type: application/json" \
  -d '{"test": true}'
```

Resposta esperada: `200` com `success: true`, `test: true` e o `event_id`
(`evt_test_...`). O receptor grava com status `TEST` e não contata ninguém.
Sem sessão de super admin, a rota responde 401/403.

## Arquivos

- `api/hooks/church-registered.ts` — rota de servidor (auth, leitura do
  banco, modo teste)
- `services/webhook/ministralOnboarding.ts` — payload, assinatura HMAC,
  normalização de WhatsApp e entrega com retries (lógica pura, testável)
- `services/supabase/auth.ts` — disparo fire-and-forget ao fim de
  `registerNewOrganization`
- `tests/ministralOnboardingWebhook.test.ts` — testes da lógica pura
