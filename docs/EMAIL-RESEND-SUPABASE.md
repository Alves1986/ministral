# E-mails do Ministral pelo Resend

Existem **dois caminhos** de e-mail no Ministral. Não confunda:

| Caminho | Quem envia | Situação |
| --- | --- | --- |
| Redefinição de senha ("Esqueci minha senha") | Nosso servidor gera o link (`api/auth/password-reset.ts`) e envia pelo **Resend** (`services/email/resend.ts`) | **Pronto no código** — não depende do painel do Supabase nem da allowlist de redirect dele |
| Demais e-mails de autenticação do Supabase: confirmação de cadastro de igreja/líder, troca de e-mail, convite do Auth | O **próprio Supabase Auth** envia, pelo SMTP configurado no painel dele | Precisa da configuração de painel abaixo (Custom SMTP apontando para o Resend) |

> A parte do Custom SMTP é **configuração de painel**, não entra no código e
> não é feita por deploy. Quem cola a chave é o Anderson, direto no painel do
> Supabase — a chave nunca passa por chat, código ou repositório.

## Por que sair do SMTP padrão do Supabase

O SMTP embutido do Supabase é só para teste: limite baixo de envios por hora e
remetente genérico, que cai fácil em spam. Foi isso que fez membros pedirem o
link de senha e o e-mail não chegar. Com o Resend, os e-mails saem do domínio
`ministral.app`, com SPF/DKIM já validados no Resend.

## Passo a passo — Custom SMTP no Supabase (uma vez)

1. No painel do Supabase do projeto do Ministral, abra
   **Authentication → Emails → SMTP Settings** (em versões mais novas:
   **Authentication → Settings → SMTP**).
2. Ative **Enable Custom SMTP** e preencha:
   - **Sender email**: o mesmo endereço do `EMAIL_FROM` configurado na Vercel
     (ex.: `noreply@ministral.app`).
   - **Sender name**: `Ministral`
   - **Host**: `smtp.resend.com`
   - **Port**: `465` (SSL) — alternativa: `587` (STARTTLS).
   - **Username**: `resend`
   - **Password**: a API key do Resend (a mesma do `RESEND_API_KEY` da Vercel),
     colada direto no painel.
3. Salve. Depois de salvar, o Supabase libera um limite maior de envios em
   **Authentication → Rate Limits** — confira o limite de e-mails por hora e
   ajuste se estiver muito baixo.
4. Em **Authentication → URL Configuration**:
   - **Site URL**: `https://ministral.app`
   - **Redirect URLs**: adicione `https://ministral.app/**`
     (vale para os links que o próprio Supabase gera: confirmação de
     cadastro, troca de e-mail etc. O link de redefinição de senha do app
     **não** depende disso: ele aponta direto para
     `https://ministral.app/redefinir-senha?token_hash=...&type=recovery`
     e o token só é consumido quando o app chama `verifyOtp` — abrir o
     link, scanner de e-mail ou prefetch não queima o token, e a tela de
     nova senha abre mesmo com outra conta logada no navegador).
5. Teste: cadastre uma igreja/líder de teste e confira se o e-mail de
   confirmação chega vindo do domínio `ministral.app` (e não cai em spam).

## Modelos em português (Authentication → Emails → Templates)

Cole nos templates correspondentes. As variáveis `{{ .ConfirmationURL }}` são
do Supabase — não altere os nomes.

### Confirm signup (confirmação de cadastro)

Assunto: `Confirme seu cadastro no Ministral`

```html
<h2>Bem-vindo ao Ministral!</h2>
<p>Falta um passo para ativar sua conta: confirme seu e-mail no botão abaixo.</p>
<p><a href="{{ .ConfirmationURL }}">Confirmar meu e-mail</a></p>
<p>Se você não se cadastrou no Ministral, ignore este e-mail.</p>
```

### Change email address (troca de e-mail)

Assunto: `Confirme a troca do seu e-mail no Ministral`

```html
<h2>Troca de e-mail</h2>
<p>Recebemos um pedido para trocar o e-mail da sua conta do Ministral para este endereço.</p>
<p><a href="{{ .ConfirmationURL }}">Confirmar a troca de e-mail</a></p>
<p>Se não foi você que pediu, ignore este e-mail e troque sua senha.</p>
```

### Reset password (redefinição de senha)

Este template **não é mais usado** pelo fluxo do app (o link agora é gerado no
servidor, aponta para `/redefinir-senha?token_hash=...` no próprio app e é
enviado pelo Resend com o modelo de `api/auth/password-reset.ts`).
Ele só apareceria se alguém disparasse a recuperação direto pelo painel/API do
Supabase. Mesmo assim, vale deixar em português:

Assunto: `Redefina sua senha do Ministral`

```html
<h2>Redefina sua senha</h2>
<p>Recebemos um pedido para redefinir a senha da sua conta no Ministral.</p>
<p><a href="{{ .ConfirmationURL }}">Criar nova senha</a></p>
<p>O link é válido por tempo limitado. Se não foi você que pediu, ignore este e-mail.</p>
```

## Variáveis de ambiente (Vercel, projeto do Ministral)

Só os **nomes** — os valores ficam na Vercel, nunca no repositório:

- `RESEND_API_KEY` — chave do Resend (envio pelo código e senha do SMTP acima)
- `EMAIL_FROM` — remetente (ex.: `noreply@ministral.app`)
- `EMAIL_REPLY_TO` — endereço de resposta (ex.: `suporte@ministral.app`)
- `APP_DOMAIN` / `APP_ORIGIN` — origem genérica do projeto. **Não** são a
  base do link de recuperação: em produção o `APP_ORIGIN` aponta para a
  página de vendas (`vendas.ministral.app`) e o link já caiu lá uma vez
  (22/12), onde não existe tela de nova senha. Não precisa mexer nelas
  por causa da redefinição.
- `AUTH_APP_ORIGIN` — **opcional**. Origem do link de redefinição de
  senha. Sem ela (ou com valor inválido/não-https), o link sai sempre de
  `https://ministral.app/redefinir-senha`. Só defina se o app mudar de
  domínio, com uma origem https válida (ex.: `https://ministral.app`).
- `SUPABASE_URL` — URL do projeto Supabase
- `SUPABASE_SERVICE_ROLE_KEY` — chave de serviço usada para gerar o link de
  recuperação no servidor (alternativa aceita: `SERVICE_ROLE_KEY`)
