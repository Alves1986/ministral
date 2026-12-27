import { generateScheduleLocally, generateScheduleWithAI } from './aiOrchestrator';
import { validateAssignment } from './aiScheduleUtils';

interface ScheduleInput {
  occurrences: { date: string; time: string; ruleId: string; title: string }[];
  roles: string[];
  members: { id: string; name: string; functions: string[] }[];
  availability: Record<string, string[] | Record<string, string>>;
  existingAssignments: { event_rule_id: string; event_date: string; role: string; member_id: string | null }[];
  rules?: {
    blockGroups?: string[][];
    memberBlocks?: string[][];
    memberPrefers?: string[][];
    allowExceptions?: string[][];
  };
  eventRoleExcludes?: Record<string, string[]>;
  memberNotes?: Record<string, string>;
  mode?: 'fill' | 'rebalance';
}

/**
 * Completa o preenchimento das vagas vazias a partir das sugestões da IA.
 * Sugestão inválida ou duplicada na mesma vaga é descartada e as vagas
 * restantes (inclusive quando a IA retorna lista vazia) são preenchidas
 * pelo algoritmo local, respeitando as mesmas regras do modo fill.
 */
export const completeScheduleFill = (input: ScheduleInput, suggestions: any[]) => {
  const seenSlots = new Set<string>();
  const valid = (Array.isArray(suggestions) ? suggestions : []).filter((a: any) => {
    if (!a || typeof a.event_date !== 'string' || !a.role || !a.event_rule_id || !a.member_id) return false;
    const slot = `${a.event_rule_id}|${a.event_date.slice(0, 10)}|${a.role}`;
    if (seenSlots.has(slot)) return false;
    if (validateAssignment(a, input as any)) return false;
    seenSlots.add(slot);
    return true;
  });
  const complement = generateScheduleLocally({
    ...input,
    mode: 'fill',
    existingAssignments: [...input.existingAssignments, ...valid],
  } as any);
  return [...valid, ...complement];
};

/**
 * Gera atribuições de escala usando a IA (assistente que entende membros,
 * funções, disponibilidade e regras de conflito).
 *
 * - Navegador: chama a função Vercel `/api/ai/schedule` (com JWT). Se falhar
 *   (rede, erro 5xx, quota), usa a geração local (heurística) como fallback.
 * - Servidor (dev/serverless): usa o orchestrator, que tenta a IA real e
 *   cai no algoritmo local se a IA falhar.
 */
export const generateAISchedule = async (input: ScheduleInput, model?: string) => {
  // Rebalance é um algoritmo determinístico local (troca de equilíbrio) —
  // não passa pela IA (a IA preenche vagas novas; rebalance reorganiza as existentes).
  if (input.mode === 'rebalance') {
    return generateScheduleLocally(input as any);
  }

  if (typeof window !== 'undefined') {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      try {
        const { getSupabase } = await import('./supabase/client');
        const sb = getSupabase();
        if (sb) {
          const { data: { session } } = await sb.auth.getSession();
          if (session?.access_token) {
            headers['Authorization'] = `Bearer ${session.access_token}`;
          }
        }
      } catch (e) {
        console.warn('[aiScheduleService] Não foi possível anexar token de sessão:', e);
      }

      const res = await fetch('/api/ai/schedule', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...input, model }),
      });

      if (res.ok) {
        const data = await res.json();
        // Lista vazia/parcial da IA não é resultado final: completa as
        // vagas restantes com o algoritmo local (antes retornava [] e a
        // tela dizia que nenhuma vaga pôde ser preenchida).
        if (Array.isArray(data)) return completeScheduleFill(input, data);
      } else {
        const errJson = await res.json().catch(() => null);
        console.warn('[aiScheduleService] /api/ai/schedule retornou erro:', res.status, errJson);
      }
      console.warn('[aiScheduleService] /api/ai/schedule não retornou atribuições; usando geração local.');
    } catch (e) {
      console.warn('[aiScheduleService] Erro ao chamar a IA; usando geração local:', e);
    }
    return generateScheduleLocally(input as any);
  }

  try {
    const result: any = await generateScheduleWithAI(input, model);
    const suggestions = Array.isArray(result) ? result : (result.assignments || []);
    return completeScheduleFill(input, suggestions);
  } catch (error) {
    console.error('[aiScheduleService] Error generating schedule:', error);
    return [];
  }
};
