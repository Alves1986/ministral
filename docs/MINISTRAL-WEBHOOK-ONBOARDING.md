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
- `whatsapp_opt_in`: reflete o **checkbox opcional** do cadastro ("Aceito
  receber mensagens no WhatsApp sobre a implantação e o uso do Ministral.",
  desmarcado por padrão, não bloqueia o cadastro). Marcou → `true`; não
  marcou → `false`. O consentimento fica gravado em
  `profiles.whatsapp_opt_in` (+ `whatsapp_opt_in_at` com o momento) e a
  rota lê do banco, nunca do navegador.
- Cidade/estado da igreja: o cadastro não coleta; vão `null`.
- `plan`: `enterprise_trial` quando a organização está no trial Enterprise;
  `trial_ends_at` é o valor real gravado na organização.

## Migration do consentimento (Supabase)

Aplicar `supabase/migrations/20261212_profiles_whatsapp_opt_in.sql` no
Supabase (SQL Editor ou CLI) **antes ou junto do deploy**. Ela adiciona
`profiles.whatsapp_opt_in` (boolean, default `false`) e
`profiles.whatsapp_opt_in_at` (timestamptz). É idempotente
(`ADD COLUMN IF NOT EXISTS`).

Sem a migration, nada quebra: o cadastro segue normalmente, a gravação do
consentimento falha de forma não bloqueante (só log) e o evento vai com
`whatsapp_opt_in: false` até a migration ser aplicada. Cadastros feitos
nessa janela não têm o consentimento registrado, mesmo se a pessoa marcou
o checkbox.

## Variáveis de ambiente (Vercel, somente servidor)

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `MINISTRAL_WEBHOOK_SECRET` | sim | Mesmo valor do receptor (`~/WA-AKG/.env` no servidor Oracle). Sem ela, a rota responde 503 e nada é disparado. |
| `MINISTRAL_WEBHOOK_URL` | não | Sobrescreve a URL do receptor. |

A rota também usa as variáveis Supabase já existentes no projeto
`gestaoescala` da Vercel: URL de `SUPABASE_URL`/`VITE_SUPABASE_URL`.
A sessão é validada com a chave pública (`VITE_SUPABASE_KEY`, com fallback
para `SUPABASE_ANON_KEY`/`VITE_SUPABASE_ANON_KEY` — mesmo padrão das rotas
`api/ai/*`), que é a mesma chave que o navegador usa para logar. As
leituras de perfil/organização usam a service key
(`SUPABASE_SERVICE_ROLE_KEY`/`SERVICE_ROLE_KEY`) quando ela existe; se essa
leitura falhar, a rota cai para o cliente público com o token do usuário.
Todas as variáveis são limpas de espaços e aspas envolventes antes do uso.
Se a validação da sessão falhar, o motivo real vai para o log do servidor
(sem token nem chave) e o cliente recebe apenas o 401 genérico.

## Enviar um evento de teste

Sem criar igreja falsa: logado como super admin no Ministral, abra a aba
**Telemetria** da área admin global e clique em **Testar webhook de
onboarding**, no cartão "Webhook de Onboarding" no topo da aba. O botão usa
a sessão atual, dispara o evento com `test: true` e mostra o status HTTP e
o corpo da resposta na tela.

Alternativa manual: pegue o token da sessão (DevTools → Application → Local
Storage → chave do Supabase → `access_token`) e rode:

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
- `services/supabase/auth.ts` — grava o consentimento no perfil e dispara
  fire-and-forget ao fim de `registerNewOrganization`
- `components/RegisterOrganizationScreen.tsx` e
  `components/OnboardingScreen.tsx` — checkbox opcional de consentimento
  junto do campo de WhatsApp
- `supabase/migrations/20261212_profiles_whatsapp_opt_in.sql` — colunas do
  consentimento em `profiles`
- `components/SuperAdminDashboard.tsx` — botão "Testar webhook de
  onboarding" na aba Telemetria do super admin
- `tests/ministralOnboardingWebhook.test.ts` — testes da lógica pura
