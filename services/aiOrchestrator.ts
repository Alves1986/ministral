// services/aiOrchestrator.ts
// ─── Gemini API — nativa e otimizada ───────────────────────

function getApiKey(): string {
  // Nunca ler chave de API no navegador: o bundle e publico.
  if (typeof window !== 'undefined') return '';
  if (typeof process !== 'undefined' && process.env) {
    return process.env.GEMINI_API_KEY || '';
  }
  return '';
}

export enum AI_TASKS {
  MINISTRY_HEALTH  = 'MINISTRY_HEALTH',
  SCALE_ANALYSIS   = 'SCALE_ANALYSIS',
  GENERATE_NOTICE  = 'GENERATE_NOTICE',
  EXPLAIN_DECISION = 'EXPLAIN_DECISION',
  TEXT_REWRITE     = 'TEXT_REWRITE',
  SCALE_SUGGESTION = 'SCALE_SUGGESTION',
  MEMBER_ANALYSIS  = 'MEMBER_ANALYSIS',
  PREVENTIVE_ALERT = 'PREVENTIVE_ALERT',
  SCALE_GENERATION = 'SCALE_GENERATION',
  WHATSAPP_MSG_REWRITE = 'WHATSAPP_MSG_REWRITE'
}

export const AI_MODELS = [
  {
    id: 'gemini-2.5-flash',
    name: 'Gemini 2.5 Flash (Recomendado)',
    description: 'Modelo ultrarrápido, estável e eficiente para análises e reescritas diárias.'
  },
  {
    id: 'gemini-3.5-flash',
    name: 'Gemini 3.5 Flash',
    description: 'Nova geração inteligente com ótimo equilíbrio de qualidade.'
  },
  {
    id: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash',
    description: 'Geração mais recente de alto desempenho e precisão.'
  },
  {
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro (Máxima Capacidade)',
    description: 'Excelente raciocínio lógico e maior capacidade de análise profunda.'
  },
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash Lite (Econômico)',
    description: 'Opção leve e rápida para tarefas simples.'
  }
];

export const OPENROUTER_MODELS = [
  {
    id: 'meta-llama/llama-3-8b-instruct:free',
    name: 'Llama 3 8B (Gratuito)',
    description: 'Modelo open-source rápido e eficiente para tarefas gerais.'
  },
  {
    id: 'anthropic/claude-3-haiku',
    name: 'Claude 3 Haiku',
    description: 'Rápido, inteligente e focado em respostas precisas.'
  },
  {
    id: 'google/gemini-flash-1.5',
    name: 'Gemini 1.5 Flash (via OpenRouter)',
    description: 'Versão do Gemini acessada pelo OpenRouter.'
  }
];

export const DEFAULT_MODEL = AI_MODELS[0].id;
export const DEFAULT_OPENROUTER_MODEL = OPENROUTER_MODELS[0].id;
export const NVIDIA_MODELS = [
  {
    id: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    name: 'Nemotron 3.5 Lightning 30B (NVIDIA)',
    description: 'Rápido e estável para análises e reescritas do dia a dia.',
  },
  {
    id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    name: 'Nemotron 3 Nano Omni 30B (NVIDIA)',
    description: 'Raciocínio com bom custo-benefício para sugestões de escala.',
  },
  {
    id: 'mistralai/mistral-large-4-1t-a52b',
    name: 'Mistral Large 4 1T (NVIDIA)',
    description: 'Contexto longo para análises profundas do ministério.',
  },
];

export const DEFAULT_NVIDIA_MODEL = NVIDIA_MODELS[0].id;

function getOpenRouterApiKey(): string {
  if (typeof process !== 'undefined' && process.env) {
    return process.env.VITE_OPENROUTER_API_KEY || process.env.OPENROUTER_API_KEY || '';
  }
  return '';
}

import { buildSchedulePrompt, extractAssignments } from './aiScheduleUtils';

// ─── Telemetry: log de uso de AI ────────────────────────────────────────
async function logAIUsage(entry: {
  organization_id?: string;
  ministry_id?: string;
  task_type: string;
  model_used: string;
  status: 'success' | 'error' | 'fallback';
  duration_ms?: number;
  error_message?: string;
}) {
  try {
    const { getSupabase } = await import('./supabase/client');
    const sb = getSupabase();
    if (!sb) return;
    await sb.from('ai_usage_logs').insert(entry);
  } catch {
    // falha silenciosa — telemetria nunca bloqueia a AI
  }
}

const GLOBAL_PERSONALITY = `
Você é um especialista em gestão de ministérios e organização de equipes.
Seu foco é: organização, equilíbrio, clareza e decisões práticas.
Evite respostas genéricas. Sempre entregue sugestões aplicáveis.
Seja direto e estruturado.
`;

interface AIContext {
  organization_name: string;
  ministry_name: string;
  total_members: number;
  active_members: number;
  roles: string[];
  history?: unknown;
  current_event?: unknown;
}

const JSON_TASKS = new Set([
  AI_TASKS.MINISTRY_HEALTH,
  AI_TASKS.GENERATE_NOTICE,
  AI_TASKS.TEXT_REWRITE,
  AI_TASKS.SCALE_GENERATION,
]);

const PROMPTS: Record<AI_TASKS, (data: any) => string> = {
  [AI_TASKS.MINISTRY_HEALTH]: (data) => `
    Analise a saúde do ministério com base nos dados fornecidos.
    DADOS: ${JSON.stringify(data)}
    REGRAS DE RESPOSTA:
    Retorne OBRIGATORIAMENTE um JSON puro seguindo a estrutura solicitada.
    ESTRUTURA:
    {
      "score": número de 0 a 100,
      "status": "otimo" | "bom" | "atencao" | "critico",
      "summary": "frase curta e direta descrevendo o estado geral",
      "alerts": ["lista de problemas detectados"],
      "suggestions": ["lista de sugestões práticas de melhoria"]
    }
  `,
  [AI_TASKS.SCALE_ANALYSIS]: (data) => `
    Analise a organização das escalas.
    Verifique: sobrecarga, repetição, falta de membros e equilíbrio geral.
    DADOS: ${JSON.stringify(data)}
    Retorne análise clara + melhorias.
    PADRÃO DE RESPOSTA:
    - Título
    - Pontos principais
    - Sugestões práticas (Markdown)
  `,
  [AI_TASKS.GENERATE_NOTICE]: (data) => `
    Crie um aviso unificado e organizado para o grupo do WhatsApp do ministério.
    DIRETRIZES:
    1. Trate todo evento como "Culto" no título da mensagem (ex: "Escala para o Culto - ${data.evento}").
    2. Liste os membros e suas funções de forma clara e visualmente agradável com emojis. ATENÇÃO: MOSTRE SOMENTE as funções e membros que estão na lista 'Membros e Funções'. Não invente funções secundárias e ignore qualquer função que não tenha um membro escalado.
    3. Inclua OBRIGATORIAMENTE ao final da mensagem o seguinte bloco de orientações:
    ⚠️ *Orientações:*
    1. Cheguem com 30 minutos de antecedência para check-list dos equipamentos.
    2. Caso haja algum imprevisto, comuniquem a liderança imediatamente.
    3. Não esqueça de Confirmar a escala realizando o check-in no aplicativo.
    Vamos juntos servir com excelência! 🚀
    INFORMAÇÕES:
    Evento: ${data.evento}
    Data: ${data.data}
    Horário: ${data.horario}
    Membros e Funções: ${data.funcoes}
    REGRAS DE RESPOSTA:
    Retorne APENAS um objeto JSON.
    ESTRUTURA:
    { "message": "Texto completo da mensagem formatado para WhatsApp (com quebras de linha e emojis)" }
  `,
  [AI_TASKS.EXPLAIN_DECISION]: (data) => `
    Explique de forma clara como a escala foi gerada.
    Inclua critérios, equilíbrio e limitações.
    DADOS: ${JSON.stringify(data)}
    PADRÃO DE RESPOSTA (Markdown):
    - Título
    - Critérios usados
    - Sugestões práticas
  `,
  [AI_TASKS.TEXT_REWRITE]: (data) => {
    const styles: Record<string, string> = {
      professional: "Reescreva o texto abaixo de forma formal, profissional e respeitosa.",
      exciting:     "Reescreva o texto abaixo de forma animada, motivadora e envolvente.",
      urgent:       "Reescreva o texto abaixo de forma urgente, direta e com senso de prioridade."
    };
    return `
      ${styles[data.tone as string] || styles.professional}
      TEXTO: "${data.text}"
      REGRAS:
      - Retorne APENAS um objeto JSON válido, sem explicações ou markdown externo.
      - A chave deve ser "html".
      - O valor DEVE ser o texto em formato HTML simples (use tags como <p>, <b>, <i>, <br>). SEM markdown como ** ou *.
      ESTRUTURA ESPERADA:
      {
        "html": "<p><b>Atenção:</b> O ensaio foi cancelado.</p>"
      }
    `;
  },
  [AI_TASKS.SCALE_SUGGESTION]: (data) => `
    Analise os dados e sugira melhorias antes da geração da escala.
    DADOS: ${JSON.stringify(data)}
    PADRÃO DE RESPOSTA (Markdown):
    - Título
    - Pontos principais
    - Sugestões práticas
  `,
  [AI_TASKS.MEMBER_ANALYSIS]: (data) => `
    Analise os membros e identifique: mais ativos, sobrecarregados e ausentes.
    DADOS: ${JSON.stringify(data)}
    PADRÃO DE RESPOSTA (Markdown):
    - Título
    - Pontos principais
    - Sugestões práticas
  `,
  [AI_TASKS.PREVENTIVE_ALERT]: (data) => `
    Detecte problemas como: falta de membros, conflitos de função e sobrecarga.
    DADOS: ${JSON.stringify(data)}
    PADRÃO DE RESPOSTA (Markdown):
    - Título
    - Pontos principais
    - Sugestões práticas
  `,
  [AI_TASKS.SCALE_GENERATION]: (_data) => '',
  [AI_TASKS.WHATSAPP_MSG_REWRITE]: (data) => {
    const tones: Record<string, string> = {
      motivador:    'Reescreva as orienta\u00e7\u00f5es de forma animada, motivadora e inspiradora. Use emojis relevantes.',
      formal:       'Reescreva as orienta\u00e7\u00f5es de forma formal, clara e respeitosa. Evite emojis em excesso.',
      acolhedor:    'Reescreva as orienta\u00e7\u00f5es de forma carinhosa, acolhedora e gentil. Use emojis suaves.',
      direto:       'Reescreva as orienta\u00e7\u00f5es de forma direta, objetiva e simples. Listas n\u00fameras curtas.',
    };
    const tone = data.tone as string || 'motivador';
    return `
      Voc\u00ea \u00e9 um especialista em comunica\u00e7\u00e3o para minist\u00e9rios de igrejas e grupos de WhatsApp.
      ${tones[tone] || tones.motivador}

      Minist\u00e9rio: ${data.ministry_name || 'Minist\u00e9rio'}
      Tom solicitado: ${tone}
      Texto original a reescrever:
      ---
      ${data.text}
      ---

      REGRAS OBRIGAT\u00d3RIAS:
      1. Retorne APENAS o texto puro reescrito, sem explica\u00e7\u00f5es, sem t\u00edtulos adicionais.
      2. O texto deve ser formatado para WhatsApp: use *negrito* com asteriscos, n\u00e3o HTML.
      3. Mantenha o formato de lista numerada se o original tiver.
      4. N\u00e3o adicione conte\u00fado inventado — apenas reescreva o que foi dado.
      5. Ao final, inclua uma frase de fechamento inspiradora para o minist\u00e9rio ${data.ministry_name || ''}.
    `;
  },
};

async function callAI(prompt: string, taskType: AI_TASKS, modelId: string): Promise<string> {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error('GEMINI_API_KEY não configurada.');

  const isJson = JSON_TASKS.has(taskType);
  const { GoogleGenAI } = await import('@google/genai');
  const ai = new GoogleGenAI({ apiKey });

  const config: any = {
    systemInstruction: 'Você é um assistente especialista em gestão eclesiástica. Responda de forma direta e técnica.'
  };

  if (isJson) {
    config.responseMimeType = "application/json";
  }

  try {
    const response = await ai.models.generateContent({
      model: modelId,
      contents: prompt,
      config
    });
    const content = response.text || '';
    if (!content) throw new Error('Gemini retornou resposta vazia.');
    return content;
  } catch (err: any) {
    throw err;
  }
}

async function callOpenRouterAI(prompt: string, taskType: AI_TASKS, modelId: string): Promise<string> {
  const apiKey = getOpenRouterApiKey();
  if (!apiKey) throw new Error('OPENROUTER_API_KEY não configurada.');

  const systemInstruction = 'Você é um assistente especialista em gestão eclesiástica. Responda de forma direta e técnica.';

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: modelId,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: prompt }
      ]
    })
  });

  if (!response.ok) {
    let errMessage = response.statusText;
    try {
      const errorData = await response.json();
      errMessage = errorData.error?.message || JSON.stringify(errorData);
    } catch (e) {}
    throw new Error(`OpenRouter API Error: ${errMessage}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content || '';
  if (!content) throw new Error('OpenRouter retornou resposta vazia.');
  return content;
}

function getNvidiaApiKey(): string {
  if (typeof window !== 'undefined') return '';
  if (typeof process !== 'undefined' && process.env) {
    return process.env.NVIDIA_API_KEY || '';
  }
  return '';
}

async function callNvidiaAI(prompt: string, taskType: AI_TASKS, modelId: string): Promise<string> {
  const apiKey = getNvidiaApiKey();
  if (!apiKey) throw new Error('NVIDIA_API_KEY não configurada.');

  const systemInstruction = 'Você é um assistente especialista em gestão eclesiástica. Responda de forma direta e técnica.';

  const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: modelId,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: prompt }
      ]
    })
  });

  if (!response.ok) {
    let errMessage = response.statusText;
    try {
      const errorData = await response.json();
      errMessage = errorData?.error?.message || JSON.stringify(errorData);
    } catch (e) {}
    const err = new Error(`NVIDIA API Error: ${errMessage}`);
    (err as any).status = response.status;
    throw err;
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content || '';
  if (!content) throw new Error('NVIDIA retornou resposta vazia.');
  return content;
}

type AIProvider = 'gemini' | 'openrouter' | 'nvidia';

function providerForModel(modelId: string): AIProvider | null {
  if (OPENROUTER_MODELS.some(m => m.id === modelId)) return 'openrouter';
  if (NVIDIA_MODELS.some(m => m.id === modelId)) return 'nvidia';
  if (AI_MODELS.some(m => m.id === modelId)) return 'gemini';
  return null;
}

async function callWithFallback(prompt: string, taskType: AI_TASKS, preferredModel?: string): Promise<string> {
  const preferredProvider = preferredModel ? providerForModel(preferredModel) : null;

  const knownModelIds =
    preferredProvider === 'openrouter' ? OPENROUTER_MODELS.map(m => m.id) :
    preferredProvider === 'nvidia' ? NVIDIA_MODELS.map(m => m.id) :
    AI_MODELS.map(m => m.id);

  const validPreferred = preferredModel && knownModelIds.includes(preferredModel) ? preferredModel : undefined;

  const order = validPreferred
    ? [validPreferred, ...knownModelIds.filter(id => id !== validPreferred)]
    : knownModelIds;

  let lastErr: Error = new Error('Todos os modelos falharam.');
  for (const model of order) {
    try {
      const provider = providerForModel(model);
      if (provider === 'openrouter') {
        return await callOpenRouterAI(prompt, taskType, model);
      }
      if (provider === 'nvidia') {
        return await callNvidiaAI(prompt, taskType, model);
      }
      return await callAI(prompt, taskType, model);
    } catch (err: any) {
      const errMsg: string = err.message || '';
      console.warn(`[runAI] Modelo ${model} falhou: ${errMsg}`);
      if (errMsg.includes('404') || errMsg.includes('NOT_FOUND')) {
        console.error(`[runAI] Modelo ${model} não existe nesta API. Pulando.`);
        lastErr = err;
        continue;
      }
      if (errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED')) {
        console.warn(`[runAI] Quota excedida para ${model}. Tentando próximo...`);
        lastErr = err;
        continue;
      }
      lastErr = err;
    }
  }
  console.error(`[runAI] Todos os modelos falharam. Último erro:`, lastErr);
  throw lastErr;
}

export async function runAI(taskType: AI_TASKS, context: AIContext | any, payload?: any, preferredModel?: string): Promise<any> {
  const startTime = Date.now();
  let status: 'success' | 'error' | 'fallback' = 'success';
  let errorMsg: string | undefined;
  let modelUsed = preferredModel || 'default';

  try {
    const targetOrgId =
      context?.organization_id ||
      (typeof window !== 'undefined' ? localStorage.getItem('current_org_id') : undefined);

    if (targetOrgId) {
      try {
        const { checkAIQuota } = await import('./supabase/aiQuotaService');
        const quotaCheck = await checkAIQuota(targetOrgId);
        if (!quotaCheck.allowed) {
          throw new Error(quotaCheck.reason || 'Limite de uso da Inteligência Artificial atingido para esta organização.');
        }
      } catch (qErr: any) {
        if (
          qErr.message?.includes('Limite semanal') ||
          qErr.message?.includes('desativado') ||
          qErr.message?.includes('atingido')
        ) {
          throw qErr;
        }
      }
    }
    if (typeof window !== 'undefined') {
    // Estamos no navegador: chamar nosso backend ao invés de ligar diretamente (esconde API Key)
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    try {
      // Autentica a chamada com o JWT do usuário (o endpoint /api/ai/run valida)
      const { getSupabase } = await import('./supabase/client');
      const sb = getSupabase();
      if (sb) {
        const { data: { session } } = await sb.auth.getSession();
        if (session?.access_token) {
          headers['Authorization'] = `Bearer ${session.access_token}`;
        }
      }
    } catch (e) {
      console.warn("[runAI] Não foi possível anexar token de sessão:", e);
    }
    const res = await fetch('/api/ai/run', {
      method: 'POST',
      headers,
      body: JSON.stringify({ taskType, context, payload, preferredModel })
    });
    if (!res.ok) {
      let errMsg = `Erro na API (${res.status})`;
      try {
        const json = await res.json();
        errMsg = json.error || json.message || errMsg;
      } catch {
        try {
          const text = await res.text();
          if (text) errMsg = `Erro na API (${res.status}): ${text.slice(0, 300)}`;
        } catch {}
      }
      throw new Error(errMsg);
    }
    const jsonResult = await res.json();
    if (targetOrgId) {
      import('./supabase/aiQuotaService').then(({ recordAIRequestUsage }) => {
        recordAIRequestUsage(targetOrgId, {
          taskType: String(taskType),
          modelUsed: preferredModel || 'default',
          durationMs: Date.now() - startTime,
          status: 'success'
        });
      }).catch(() => {});
    }
    return jsonResult;
  }

  if (taskType === AI_TASKS.SCALE_GENERATION) {
    return generateScheduleLocally(payload);
  }

  let actualContext = context as AIContext;
  let actualPayload = payload;

  if (!payload && context && !(context as AIContext).organization_name) {
    actualPayload = context;
    actualContext = { organization_name: 'Geral', ministry_name: 'Geral', total_members: 0, active_members: 0, roles: [] };
  }

  if (!actualPayload) throw new Error('Payload is required for AI task');

  const promptGenerator = PROMPTS[taskType];
  if (!promptGenerator) throw new Error(`Task type ${taskType} not implemented.`);

  const fullPrompt = `
    ${GLOBAL_PERSONALITY}
    CONTEXTO DA ORGANIZAÇÃO:
    - Organização: ${actualContext.organization_name}
    - Ministério: ${actualContext.ministry_name}
    - Total de Membros: ${actualContext.total_members}
    - Membros Ativos: ${actualContext.active_members}
    - Funções: ${(actualContext.roles || []).join(', ')}
    TAREFA:
    ${promptGenerator(actualPayload)}
  `;

  try {
    const content = await callWithFallback(fullPrompt, taskType, preferredModel);
    return parseAIResponse(content, taskType);
  } catch (error: any) {
    // nosemgrep
    console.error(`[AIOrchestrator] Falha para task ${taskType}:`, error);
    throw new Error(`Erro na IA (${taskType}): ${error.message || 'Erro desconhecido'}`);
  }
  } catch (error: any) {
    status = 'error';
    errorMsg = error.message;
    throw error;
  } finally {
    logAIUsage({
      task_type: taskType,
      model_used: modelUsed,
      status,
      duration_ms: Date.now() - startTime,
      error_message: errorMsg
    });
  }
}

function parseAIResponse(content: string, taskType: AI_TASKS): any {
  let cleaned = content;
  try {
    cleaned = cleaned.trim();

    const jsonBlockMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (jsonBlockMatch) {
      const parsed = JSON.parse(jsonBlockMatch[1].trim());
      return extractByTask(parsed, taskType);
    }

    const firstBrace = cleaned.indexOf('{');
    const firstBracket = cleaned.indexOf('[');
    let jsonStart = -1;
    let jsonEnd = -1;

    if (firstBrace !== -1 && firstBracket !== -1) {
      if (firstBrace < firstBracket) {
        jsonStart = firstBrace;
        jsonEnd = cleaned.lastIndexOf('}') + 1;
      } else {
        jsonStart = firstBracket;
        jsonEnd = cleaned.lastIndexOf(']') + 1;
      }
    } else if (firstBrace !== -1) {
      jsonStart = firstBrace;
      jsonEnd = cleaned.lastIndexOf('}') + 1;
    } else if (firstBracket !== -1) {
      jsonStart = firstBracket;
      jsonEnd = cleaned.lastIndexOf(']') + 1;
    }

    if (jsonStart !== -1 && jsonEnd > jsonStart) {
      const jsonStr = cleaned.slice(jsonStart, jsonEnd);
      const parsed = JSON.parse(jsonStr);
      return extractByTask(parsed, taskType);
    }
    return cleaned;
  } catch (err) {
    return cleaned;
  }
}

function extractByTask(parsed: any, taskType: AI_TASKS): any {
  if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
    if (taskType === AI_TASKS.GENERATE_NOTICE) {
      if (parsed.message) return [{ name: 'Grupo do Ministério', role: 'Aviso Geral', message: parsed.message }];
    }
    if ('messages' in parsed) return parsed.messages;
  }
  return parsed;
}

// ─── Geração de Escala Local ───────────────────────────────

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
  eventRoleExcludes?: Record<string, string[]>; // { ruleId: ['Camera', 'Transmissao'] }
  memberNotes?: Record<string, string>;          // { 'userId_YYYY-MM': 'texto da observação' }
  mode?: 'fill' | 'rebalance';
}

interface Assignment {
  event_rule_id: string;
  event_date: string;
  role: string;
  member_id: string;
  replacedMemberId?: string; // Modo rebalance: quem está sendo substituído
  memberNote?: string;       // Observação deixada pelo membro para o mês
}

type ExistingAssignment = ScheduleInput['existingAssignments'][number];

/** Normaliza qualquer formato de data para YYYY-MM-DD */
function normalizeDate(d: string): string {
  return d.slice(0, 10);
}

// ─── Helpers de Disponibilidade e Regras (module-level) ────────────────────

function isMemberAvailable(
  memberId: string,
  date: string,
  time: string,
  availability: Record<string, string[] | Record<string, string>>
): boolean {
  const avail = availability[memberId];
  const month = date.substring(0, 7);

  // ── Formato ARRAY (novo modelo opt-out: array de ausencias) ──────────────
  if (Array.isArray(avail)) {
    // Mes inteiro bloqueado
    if (avail.includes(`${month}-BLK`)) return false;

    // Mes inteiro disponivel (marcador FREE) ou array vazio = disponivel
    if (avail.includes(`${month}-FREE`) || avail.length === 0) return true;

    // Dia inteiro ausente
    if (avail.includes(date)) return false;

    // Ausencia por periodo
    const timePart = time.slice(0, 5);
    if (avail.includes(`${date}_${timePart}`)) return false;

    const hour = parseInt(timePart.slice(0, 2), 10);
    const isMorning = hour < 12;
    if (isMorning && avail.includes(`${date}_M`)) return false;
    if (!isMorning && avail.includes(`${date}_N`)) return false;

    // Nenhuma ausencia para esta data = disponivel
    return true;
  }

  // ── Formato OBJETO legado ─────────────────────────────────────────────────
  // Convertido por fetchAvailabilityForEditor a partir do novo modelo.
  // Chave = data disponivel, valor = 'all'|'M'|'N'|'BLK'.
  // Chave ausente = indisponivel (dia de ausencia ou mes nao preenchido).
  if (avail && typeof avail === 'object') {
    // Verificar marcador BLK de mes inteiro (formato legado: YYYY-MM-01-BLK)
    if ((avail as Record<string, string>)[`${month}-01-BLK`] === 'BLK') return false;
    // Formato antigo de BLK
    if ((avail as Record<string, string>)[`${month}-01`] === 'BLK') return false;

    const dayVal = (avail as Record<string, string>)[date];

    // Sem registro para este dia = ausencia marcada (novo modelo convertido)
    if (!dayVal) return false;
    if (dayVal === 'unavailable') return false;
    if (dayVal === 'all') return true;

    const hour = parseInt(time.split(':')[0], 10);
    if (dayVal === 'M') return hour < 12;
    if (dayVal === 'N') return hour >= 18;
    if (dayVal === 'T') return hour >= 12 && hour < 18;
    return true;
  }

  // Sem dados de disponibilidade: novo modelo opt-out = disponivel por padrao
  return true;
}

function hasSundayTurnConflict(
  memberId: string,
  date: string,
  time: string,
  allAssignments: ExistingAssignment[],
  occurrences: ScheduleInput['occurrences']
): boolean {
  const weekday = new Date(date + 'T12:00:00').getDay();
  if (weekday !== 0) return false;
  const hour = parseInt(time.split(':')[0], 10);
  const isMorning = hour < 12;
  return allAssignments.some(a => {
    if (a.member_id !== memberId || normalizeDate(a.event_date) !== date) return false;
    const occ = occurrences.find(
      o => o.ruleId === a.event_rule_id && o.date === normalizeDate(a.event_date)
    );
    if (!occ) return false;
    const assignedHour = parseInt(occ.time.split(':')[0], 10);
    return isMorning !== (assignedHour < 12);
  });
}

function hasBlockGroupConflict(
  memberId: string,
  role: string,
  ruleId: string,
  date: string,
  allAssignments: ExistingAssignment[],
  rules?: ScheduleInput['rules']
): boolean {
  if (!rules?.blockGroups?.length) return false;
  const targetBase = role.replace(/\s\d+$/, '');
  const memberInEvent = allAssignments.filter(
    a => a.member_id === memberId &&
         a.event_rule_id === ruleId &&
         normalizeDate(a.event_date) === date
  );
  for (const group of rules.blockGroups) {
    const groupMatchesTarget = group.some(g => g === role || g === targetBase || g.toLowerCase() === targetBase.toLowerCase());
    if (!groupMatchesTarget) continue;
    const conflicting = memberInEvent.find(a => {
      const aBase = a.role.replace(/\s\d+$/, '');
      return group.some(g => g === a.role || g === aBase || g.toLowerCase() === aBase.toLowerCase());
    });
    if (!conflicting) continue;
    const conflictingBase = conflicting.role.replace(/\s\d+$/, '');
    const hasException = rules.allowExceptions?.some(exc =>
      (exc.includes(role) || exc.includes(targetBase)) &&
      (exc.includes(conflicting.role) || exc.includes(conflictingBase))
    );
    if (!hasException) return true;
  }
  return false;
}

function hasMemberBlockConflict(
  memberId: string,
  ruleId: string,
  date: string,
  allAssignments: ExistingAssignment[],
  rules?: ScheduleInput['rules']
): boolean {
  if (!rules?.memberBlocks?.length) return false;
  const membersInEvent = allAssignments
    .filter(a => a.event_rule_id === ruleId && normalizeDate(a.event_date) === date)
    .map(a => a.member_id);
  for (const block of rules.memberBlocks) {
    if (block.includes(memberId)) {
      const blocked = block.find(id => id !== memberId);
      if (blocked && membersInEvent.includes(blocked)) return true;
    }
  }
  return false;
}

function getPreferredPartners(memberId: string, rules?: ScheduleInput['rules']): string[] {
  if (!rules?.memberPrefers?.length) return [];
  return rules.memberPrefers
    .filter(pair => pair.includes(memberId))
    .map(pair => pair.find(id => id !== memberId)!)
    .filter(Boolean);
}

// ─── Modo Fill: preenche vagas vazias ───────────────────────────────────────

function fillSchedule(data: ScheduleInput): Assignment[] {
  const result: Assignment[] = [];

  // Inicializa contadores com escalas já existentes (evita sobrecarregar quem já foi escalado)
  const assignCount: Record<string, number> = {};
  data.members.forEach(m => { assignCount[m.id] = 0; });
  data.existingAssignments.forEach(a => {
    if (a.member_id && a.role !== '__EVENT_EXCLUDED__' && assignCount[a.member_id] !== undefined) {
      assignCount[a.member_id] = (assignCount[a.member_id] || 0) + 1;
    }
  });

  const allAssignments = (): ExistingAssignment[] => [
    ...data.existingAssignments,
    ...result
  ];

  for (const occ of data.occurrences) {
    for (const role of data.roles) {
      // Verifica se esta função está excluída para este evento específico
      const excludedRoles = data.eventRoleExcludes?.[occ.ruleId] || [];
      if (excludedRoles.includes(role)) continue;

      // Vaga já preenchida — pula. Linha placeholder sem membro
      // (member_id nulo) é vaga vazia, igual ao modo rebalance.
      const alreadyFilled = allAssignments().some(
        a => a.event_rule_id === occ.ruleId &&
             normalizeDate(a.event_date) === occ.date &&
             a.role === role &&
             a.member_id
      );
      if (alreadyFilled) continue;

      const baseRole = role.replace(/\s\d+$/, '');

      // Filtra membros elegíveis respeitando todas as regras
      const eligible = data.members.filter(m => {
        // Verifica se o membro possui a função (suporta sufixo numérico, ex: Vocal 1 -> Vocal)
        const hasRole = (m.functions || []).some(
          f => f === role || f === baseRole || f.toLowerCase() === baseRole.toLowerCase()
        );
        if (!hasRole) return false;

        // Não pode ser escalado duas vezes no mesmo evento com a mesma função base (ex: Vocal 1 e Vocal 2)
        const memberRolesInEvent = allAssignments()
          .filter(a => a.member_id === m.id && a.event_rule_id === occ.ruleId && normalizeDate(a.event_date) === occ.date)
          .map(a => a.role);

        const hasSameBaseRoleInEvent = memberRolesInEvent.some(
          r => r.replace(/\s\d+$/, '').toLowerCase() === baseRole.toLowerCase()
        );
        if (hasSameBaseRoleInEvent) return false;

        // Se já está no evento em outra função diferente: só pode se houver exceção explícita
        if (memberRolesInEvent.length > 0) {
          const allowedByException = memberRolesInEvent.every(existingRole => {
            const existingBase = existingRole.replace(/\s\d+$/, '');
            return data.rules?.allowExceptions?.some(exc =>
              (exc.includes(role) || exc.includes(baseRole)) &&
              (exc.includes(existingRole) || exc.includes(existingBase))
            );
          });
          if (!allowedByException) return false;
        }

        if (!isMemberAvailable(m.id, occ.date, occ.time, data.availability)) return false;
        if (hasSundayTurnConflict(m.id, occ.date, occ.time, allAssignments(), data.occurrences)) return false;
        if (hasBlockGroupConflict(m.id, role, occ.ruleId, occ.date, allAssignments(), data.rules)) return false;
        if (hasMemberBlockConflict(m.id, occ.ruleId, occ.date, allAssignments(), data.rules)) return false;
        return true;
      });

      if (eligible.length === 0) continue;

      const membersInEvent = allAssignments()
        .filter(a => a.event_rule_id === occ.ruleId && normalizeDate(a.event_date) === occ.date)
        .map(a => a.member_id);

      // Prioridade 1: membro com parceiro preferido já no evento
      let chosen = eligible.find(m =>
        getPreferredPartners(m.id, data.rules).some(p => membersInEvent.includes(p))
      );

      // Prioridade 2: membro menos escalado no mês
      if (!chosen) {
        const sorted = [...eligible].sort(
          (a, b) => (assignCount[a.id] || 0) - (assignCount[b.id] || 0)
        );
        chosen = sorted[0];
      }

      // Verifica se o membro escolhido tem observação para o mês
      const monthKey = occ.date.substring(0, 7);
      const memberNote = data.memberNotes?.[`${chosen.id}_${monthKey}`];

      result.push({
        event_rule_id: occ.ruleId,
        event_date: occ.date,
        role,
        member_id: chosen.id,
        ...(memberNote ? { memberNote } : {})
      });
      assignCount[chosen.id] = (assignCount[chosen.id] || 0) + 1;
    }
  }

  return result;
}

// === Modo Rebalance: preenche vagas vazias e equilibra a carga mensal ===

function rebalanceSchedule(data: ScheduleInput): Assignment[] {
  const result: Assignment[] = [];

  // 1. Contagem atual de escalas por membro (ignora marcadores de exclusão)
  const mutableCounts: Record<string, number> = {};
  data.members.forEach(m => { mutableCounts[m.id] = 0; });
  data.existingAssignments.forEach(a => {
    if (a.member_id && a.role !== '__EVENT_EXCLUDED__' && mutableCounts[a.member_id] !== undefined) {
      mutableCounts[a.member_id]++;
    }
  });

  const allAssignments = (): ExistingAssignment[] => [
    ...data.existingAssignments,
    ...result
  ];

  // ───────────────────────────────────────────────────────────────────────────
  // ETAPA 1: Preencher vagas vazias priorizando rigorosamente o equilíbrio
  //          (quem tem menos escalas no mês recebe prioridade máxima)
  // ───────────────────────────────────────────────────────────────────────────
  for (const occ of data.occurrences) {
    for (const role of data.roles) {
      // Verifica se esta função está excluída para este evento específico
      const excludedRoles = data.eventRoleExcludes?.[occ.ruleId] || [];
      if (excludedRoles.includes(role)) continue;

      // Vaga já preenchida (no banco ou já preenchida nesta execução) — pula
      const alreadyFilled = allAssignments().some(
        a => a.event_rule_id === occ.ruleId &&
             normalizeDate(a.event_date) === occ.date &&
             a.role === role &&
             a.member_id
      );
      if (alreadyFilled) continue;

      const baseRole = role.replace(/\s\d+$/, '');

      // Filtra membros elegíveis respeitando todas as regras
      const eligible = data.members.filter(m => {
        // Função do membro (suporta sufixos numéricos como 'Vocal 1' -> 'Vocal')
        const hasRole = (m.functions || []).some(
          f => f === role || f === baseRole || f.toLowerCase() === baseRole.toLowerCase()
        );
        if (!hasRole) return false;

        // Não pode ser escalado duas vezes no mesmo evento com a mesma função base (ex: Vocal 1 e Vocal 2)
        const memberRolesInEvent = allAssignments()
          .filter(a => a.member_id === m.id && a.event_rule_id === occ.ruleId && normalizeDate(a.event_date) === occ.date)
          .map(a => a.role);

        const hasSameBaseRoleInEvent = memberRolesInEvent.some(
          r => r.replace(/\s\d+$/, '').toLowerCase() === baseRole.toLowerCase()
        );
        if (hasSameBaseRoleInEvent) return false;

        // Se já está no evento em outra função diferente: só pode se houver exceção explícita
        if (memberRolesInEvent.length > 0) {
          const allowedByException = memberRolesInEvent.every(existingRole => {
            const existingBase = existingRole.replace(/\s\d+$/, '');
            return data.rules?.allowExceptions?.some(exc =>
              (exc.includes(role) || exc.includes(baseRole)) &&
              (exc.includes(existingRole) || exc.includes(existingBase))
            );
          });
          if (!allowedByException) return false;
        }

        if (!isMemberAvailable(m.id, occ.date, occ.time, data.availability)) return false;
        if (hasSundayTurnConflict(m.id, occ.date, occ.time, allAssignments(), data.occurrences)) return false;
        if (hasBlockGroupConflict(m.id, role, occ.ruleId, occ.date, allAssignments(), data.rules)) return false;
        if (hasMemberBlockConflict(m.id, occ.ruleId, occ.date, allAssignments(), data.rules)) return false;
        return true;
      });

      if (eligible.length === 0) continue;

      const membersInEvent = allAssignments()
        .filter(a => a.event_rule_id === occ.ruleId && normalizeDate(a.event_date) === occ.date)
        .map(a => a.member_id);

      // ORDENAÇÃO POR EQUILÍBRIO:
      // 1) Menor quantidade de escalas no mês
      // 2) Se empate, prioriza parceiro preferido já no evento
      // 3) Ordem alfabética
      const sorted = [...eligible].sort((a, b) => {
        const diff = (mutableCounts[a.id] || 0) - (mutableCounts[b.id] || 0);
        if (diff !== 0) return diff;

        const aPref = getPreferredPartners(a.id, data.rules).some(p => membersInEvent.includes(p));
        const bPref = getPreferredPartners(b.id, data.rules).some(p => membersInEvent.includes(p));
        if (aPref && !bPref) return -1;
        if (!aPref && bPref) return 1;

        return a.name.localeCompare(b.name);
      });

      const chosen = sorted[0];
      const monthKey = occ.date.substring(0, 7);
      const memberNote = data.memberNotes?.[`${chosen.id}_${monthKey}`];

      result.push({
        event_rule_id: occ.ruleId,
        event_date: occ.date,
        role,
        member_id: chosen.id,
        ...(memberNote ? { memberNote } : {})
      });
      mutableCounts[chosen.id] = (mutableCounts[chosen.id] || 0) + 1;
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // ETAPA 2: Se ainda houver desequilíbrio significativo entre membros com a
  //          mesma função, sugerir trocas (swaps) nas escalas preenchidas
  // ───────────────────────────────────────────────────────────────────────────
  const swappedKeys = new Set<string>();
  let improvementMade = true;
  let iterations = 0;
  const MAX_ITERATIONS = 40;

  while (improvementMade && iterations < MAX_ITERATIONS) {
    improvementMade = false;
    iterations++;

    // Membros com mais escalas primeiro
    const sortedMembers = [...data.members].sort(
      (a, b) => (mutableCounts[b.id] || 0) - (mutableCounts[a.id] || 0)
    );

    for (const heavyMember of sortedMembers) {
      const heavyCount = mutableCounts[heavyMember.id] || 0;
      if (heavyCount <= 1) continue; // Não há como aliviar quem tem 1 ou 0 escalas

      // Busca as escalas do membro sobrecarregado (apenas escalas existentes no banco)
      const heavyAssignments = data.existingAssignments
        .filter(a => a.member_id === heavyMember.id && a.role !== '__EVENT_EXCLUDED__')
        .sort((a, b) => b.event_date.localeCompare(a.event_date));

      for (const assign of heavyAssignments) {
        const key = `${assign.event_rule_id}|${normalizeDate(assign.event_date)}|${assign.role}`;
        if (swappedKeys.has(key)) continue;

        const occ = data.occurrences.find(
          o => o.ruleId === assign.event_rule_id && o.date === normalizeDate(assign.event_date)
        );
        if (!occ) continue;

        // Membros presentes no evento (excluindo quem vai sair)
        const currentEventAssignments = [
          ...data.existingAssignments.filter(
            a => a.event_rule_id === assign.event_rule_id &&
                 normalizeDate(a.event_date) === normalizeDate(assign.event_date) &&
                 a.member_id !== heavyMember.id
          ),
          ...result.filter(
            r => r.event_rule_id === assign.event_rule_id &&
                 r.event_date === normalizeDate(assign.event_date)
          )
        ];
        const membersInEvent = currentEventAssignments.map(a => a.member_id);
        const targetBaseRole = assign.role.replace(/\s\d+$/, '');

        // Candidatos que reduzem a diferença de carga (contagem <= heavyCount - 2)
        const candidates = data.members.filter(m => {
          if (m.id === heavyMember.id) return false;
          const mCount = mutableCounts[m.id] || 0;
          if (mCount > heavyCount - 2) return false;

          const hasRole = (m.functions || []).some(
            f => f === assign.role || f === targetBaseRole || f.toLowerCase() === targetBaseRole.toLowerCase()
          );
          if (!hasRole) return false;

          if (membersInEvent.includes(m.id)) return false;
          if (!isMemberAvailable(m.id, occ.date, occ.time, data.availability)) return false;
          if (hasBlockGroupConflict(m.id, assign.role, assign.event_rule_id, normalizeDate(assign.event_date), currentEventAssignments, data.rules)) return false;
          if (hasMemberBlockConflict(m.id, assign.event_rule_id, normalizeDate(assign.event_date), currentEventAssignments, data.rules)) return false;

          const tempAll: ExistingAssignment[] = [
            ...data.existingAssignments.filter(
              a => !(a.member_id === heavyMember.id &&
                     a.event_rule_id === assign.event_rule_id &&
                     normalizeDate(a.event_date) === normalizeDate(assign.event_date))
            ),
            ...result
          ];
          if (hasSundayTurnConflict(m.id, occ.date, occ.time, tempAll, data.occurrences)) return false;

          return true;
        }).sort((a, b) => (mutableCounts[a.id] || 0) - (mutableCounts[b.id] || 0));

        if (candidates.length > 0) {
          const replacement = candidates[0];
          const monthKey = occ.date.substring(0, 7);
          const memberNote = data.memberNotes?.[`${replacement.id}_${monthKey}`];

          result.push({
            event_rule_id: assign.event_rule_id,
            event_date: normalizeDate(assign.event_date),
            role: assign.role,
            member_id: replacement.id,
            replacedMemberId: heavyMember.id,
            ...(memberNote ? { memberNote } : {})
          });

          mutableCounts[heavyMember.id]--;
          mutableCounts[replacement.id]++;
          swappedKeys.add(key);
          improvementMade = true;
          break;
        }
      }

      if (improvementMade) break;
    }
  }

  return result;
}

// ─── Entry Point ────────────────────────────────────────────────────────────

export function generateScheduleLocally(data: ScheduleInput): Assignment[] {
  if (data.mode === 'rebalance') {
    return rebalanceSchedule(data);
  }
  return fillSchedule(data);
}

export async function generateScheduleWithAI(data: ScheduleInput, model?: string): Promise<Assignment[]> {
  // Rebalance continua no algoritmo local (troca de equilíbrio é determinística)
  if (data.mode === 'rebalance') {
    return generateScheduleLocally(data);
  }

  // GERAÇÃO POR IA (assistente): entende membros, funções, disponibilidade e regras.
  // Se a IA falhar (chave, rede, quota) ou retornar vazio, cai no algoritmo local.
  try {
    const prompt = buildSchedulePrompt(data);
    const raw = await callWithFallback(prompt, AI_TASKS.SCALE_GENERATION, model);
    const assignments = extractAssignments(raw);
    if (assignments.length > 0) {
      console.log(`[generateScheduleWithAI] IA gerou ${assignments.length} atribuições para a escala.`);
      return assignments as Assignment[];
    }
    console.warn('[generateScheduleWithAI] IA retornou 0 atribuições válidas. Usando fallback local.');
  } catch (e: any) {
    console.warn('[generateScheduleWithAI] IA falhou; usando fallback local:', e?.message || e);
  }
  return generateScheduleLocally(data);
}

