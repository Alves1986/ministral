# Ministral — Regras do Agente

## Identidade do projeto
- SaaS multi-tenant de gestão de ministérios para igrejas
- Stack: React 18 + TypeScript + Vite + TailwindCSS + Supabase + Zustand + TanStack Query
- Deploy: Vercel. Backend: Supabase Edge Functions (Deno/TypeScript)
- IA: Gemini API (@google/genai) via `services/aiOrchestrator.ts`
- Pagamentos: Stripe e Asaas. Notificações: Web Push + WhatsApp (Baileys/CodeChat)

## Convenções arquiteturais — NÃO quebre estas regras
- Chave de escala usa pipe: `ruleId|date|role` (nunca mudar separador)
- Funções dos membros ficam em `ministry_members.functions` (não em outro campo)
- Imagens do sistema em `/public/branding/` — logo do sistema preservado em loading/login/PWA
- Logo da igreja aparece APENAS em header/sidebar (nunca em telas de sistema)
- GloryCoin é o nome final da moeda de gamificação (não renomear)
- Planos: trial / pro / enterprise
- Multi-tenancy: sempre filtrar por `organizationId` + `ministryId`

## Regras de desenvolvimento
- NUNCA declare uma tarefa concluída sem evidência de que funciona
- SEMPRE escreva o teste que falha ANTES de implementar a correção (TDD)
- Qualquer alteração em Edge Functions DEVE ser testada localmente com `supabase functions serve`
- Ao refatorar componentes grandes (ScheduleEditorV2, App.tsx), dividir em tarefas atômicas
- Commits: Conventional Commits obrigatório (`feat:`, `fix:`, `refactor:`, `test:`)

## Bugs conhecidos (contexto ativo)
1. **Race condition de disponibilidade**: mitigada com conciliação cirúrgica e optimistic update no cache TanStack Query.
2. **Ministry-switching lento**: mitigado com cancelamento sequencial via switchSequenceRef e paralelização.

## Design system
- Cor primária (navy): #0f1f3d
- Cor de destaque (gold): #c9a84c
- Mobile-first / PWA — priorizar layouts de tela pequena
- Componentes Tailwind: sem dependências de UI externas além das já instaladas

## Contexto da última sessão (atualizar ao fechar)
- Último trabalho: Exposição das rotas públicas diretas `https://ministral.app/privacidade` e `https://ministral.app/termos` (`public/privacidade.html`, `public/termos.html`, `vercel.json`, `server.ts`, `index.html`, `index.tsx`, `components/LegalDocuments.tsx`, `components/LoginScreen.tsx` e `tests/legalRoutes.test.ts`) para verificação oficial da marca no Google Cloud Console (OAuth), além da correção do vínculo em `ministry_members` no cadastro por convite (`20261205_fix_ministry_members_and_backfill.sql`).
- Próximo passo: Rodar `git push origin main` para publicar na Vercel e enviar a tela de consentimento OAuth para verificação no Google Cloud Console.
