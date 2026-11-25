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
- Último trabalho: Liberação de 3 meses gratuitos no plano Enterprise para novas organizações (`utils/planPolicy.ts`, `services/supabase/auth.ts`, `context/SessionContext.tsx`, `components/PlanScreen.tsx`, `components/OnboardingScreen.tsx`, `components/RegisterOrganizationScreen.tsx`, `components/SuperAdminDashboard.tsx`, migração `supabase/migrations/20261124_new_orgs_enterprise_trial_3_months.sql` e testes `tests/newOrgEnterpriseTrial.test.ts`). Total de 25 suítes e 129 testes aprovados via Vitest, `tsc --noEmit` sem erros e `npm run build` gerado com sucesso.
- Próximo passo: Aplicar a migration `20261124_new_orgs_enterprise_trial_3_months.sql` no banco Supabase de produção e commitar as alterações.
