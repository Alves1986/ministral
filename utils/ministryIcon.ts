/**
 * Ícone de cada ministério, detectado pelo nome (pt-BR).
 *
 * O admin pode fixar um ícone manualmente (coluna `icon` em
 * organization_ministries); sem escolha manual, o ícone nasce do nome —
 * inclusive no ministério criado pelo link do líder, sem passo extra.
 * Nome não reconhecido vira monograma com as iniciais, nunca um ícone
 * genérico sem relação com o ministério.
 */

export type MinistryIconKey =
  | "louvor"
  | "midia"
  | "projecao"
  | "som"
  | "iluminacao"
  | "danca"
  | "teatro"
  | "infantil"
  | "adolescentes"
  | "jovens"
  | "mulheres"
  | "homens"
  | "casais"
  | "idosos"
  | "intercessao"
  | "recepcao"
  | "diaconato"
  | "ensino"
  | "missoes"
  | "estacionamento"
  | "limpeza"
  | "cozinha"
  | "celula"
  | "secretaria"
  | "tesouraria"
  | "seguranca"
  | "visitacao";

export interface MinistryIconOption {
  key: MinistryIconKey;
  label: string;
}

/** Opções oferecidas no seletor manual de ícone. */
export const MINISTRY_ICON_OPTIONS: MinistryIconOption[] = [
  { key: "louvor", label: "Louvor / música" },
  { key: "midia", label: "Mídia / comunicação" },
  { key: "projecao", label: "Projeção" },
  { key: "som", label: "Som / áudio" },
  { key: "iluminacao", label: "Iluminação" },
  { key: "danca", label: "Dança" },
  { key: "teatro", label: "Teatro / artes" },
  { key: "infantil", label: "Infantil" },
  { key: "adolescentes", label: "Adolescentes" },
  { key: "jovens", label: "Jovens" },
  { key: "mulheres", label: "Mulheres" },
  { key: "homens", label: "Homens" },
  { key: "casais", label: "Casais / família" },
  { key: "idosos", label: "Idosos" },
  { key: "intercessao", label: "Intercessão / oração" },
  { key: "recepcao", label: "Recepção / acolhimento" },
  { key: "diaconato", label: "Diaconato / serviço" },
  { key: "ensino", label: "Ensino / EBD" },
  { key: "missoes", label: "Missões / evangelismo" },
  { key: "estacionamento", label: "Estacionamento" },
  { key: "limpeza", label: "Limpeza / zeladoria" },
  { key: "cozinha", label: "Cozinha / cantina" },
  { key: "celula", label: "Célula / grupos" },
  { key: "secretaria", label: "Secretaria / administração" },
  { key: "tesouraria", label: "Tesouraria / finanças" },
  { key: "seguranca", label: "Segurança / patrimônio" },
  { key: "visitacao", label: "Visitação / cuidado" },
];

const KNOWN_KEYS = new Set<string>(MINISTRY_ICON_OPTIONS.map((o) => o.key));

export function isMinistryIconKey(value: unknown): value is MinistryIconKey {
  return typeof value === "string" && KNOWN_KEYS.has(value);
}

/** Remove acentos, baixa a caixa e normaliza separadores para espaços. */
export function normalizeMinistryName(value: string): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Regras em ordem: as mais específicas primeiro, para "Mídia do Louvor"
 * ser mídia e "Louvor Infantil" não cair em louvor genérico antes da hora.
 * Cada termo casa como palavra/frase inteira no nome normalizado.
 */
const RULES: Array<{ key: MinistryIconKey; terms: string[] }> = [
  { key: "projecao", terms: ["projecao", "projetor", "datashow", "telas", "telao"] },
  { key: "midia", terms: ["midia", "comunicacao", "video", "videos", "foto", "fotografia", "filmagem", "transmissao", "live", "redes sociais", "social media", "criativo", "design"] },
  { key: "som", terms: ["som", "audio", "sonorizacao", "mesa de som"] },
  { key: "iluminacao", terms: ["iluminacao", "luz", "ilumina"] },
  { key: "danca", terms: ["danca", "coreografia", "ballet", "bale"] },
  { key: "teatro", terms: ["teatro", "artes", "drama", "encenacao"] },
  { key: "infantil", terms: ["infantil", "kids", "criancas", "crianca", "bercario", "maternal", "departamento infantil"] },
  { key: "adolescentes", terms: ["adolescentes", "adolescente", "teens", "teen", "juniores"] },
  { key: "jovens", terms: ["jovens", "jovem", "juventude", "mocidade"] },
  { key: "mulheres", terms: ["mulheres", "mulher", "feminino", "irmas", "saf"] },
  { key: "homens", terms: ["homens", "homem", "masculino", "varoes", "irmaos"] },
  { key: "casais", terms: ["casais", "casal", "casamento", "familia", "familias"] },
  { key: "idosos", terms: ["idosos", "idoso", "terceira idade", "melhor idade", "senior", "seniores"] },
  { key: "intercessao", terms: ["intercessao", "oracao", "intercessores", "vigilia"] },
  { key: "recepcao", terms: ["recepcao", "boas vindas", "acolhimento", "integracao", "recepcionistas", "portaria"] },
  { key: "estacionamento", terms: ["estacionamento", "transito"] },
  { key: "limpeza", terms: ["limpeza", "zeladoria", "conservacao"] },
  { key: "cozinha", terms: ["cozinha", "cantina", "lanchonete", "culinaria"] },
  { key: "ensino", terms: ["ensino", "ebd", "escola biblica", "discipulado", "estudo biblico", "teologia", "capacitacao"] },
  { key: "missoes", terms: ["missoes", "missao", "missionario", "missionarios", "evangelismo", "evangelizacao"] },
  { key: "celula", terms: ["celula", "celulas", "grupos pequenos", "grupo pequeno", "pequenos grupos", "gc", "gcs", "comunidade"] },
  { key: "secretaria", terms: ["secretaria", "administracao", "administrativo", "adm", "escritorio"] },
  { key: "tesouraria", terms: ["tesouraria", "financas", "financeiro", "contabilidade"] },
  { key: "seguranca", terms: ["seguranca", "patrimonio", "vigilancia"] },
  { key: "visitacao", terms: ["visitacao", "visitas", "hospital", "capelania", "cuidado", "acolhimento pastoral"] },
  { key: "diaconato", terms: ["diaconato", "diaconos", "diacono", "diaconisas", "servico", "apoio", "servir"] },
  { key: "louvor", terms: ["louvor", "adoracao", "musica", "banda", "coral", "canto", "cantores", "instrumental", "orquestra", "vocal"] },
];

function matchesTerm(normalized: string, term: string): boolean {
  return ` ${normalized} `.includes(` ${term} `);
}

/**
 * Ícone automático pelo nome (e, se preciso, pela sigla).
 * Retorna null quando nada casa — a UI mostra o monograma.
 */
export function ministryIconKeyForName(
  label?: string | null,
  code?: string | null,
): MinistryIconKey | null {
  const normalized = normalizeMinistryName(label || "");
  if (normalized) {
    for (const rule of RULES) {
      if (rule.terms.some((term) => matchesTerm(normalized, term))) {
        return rule.key;
      }
    }
  }
  const normalizedCode = normalizeMinistryName(code || "");
  if (normalizedCode) {
    for (const rule of RULES) {
      if (rule.terms.some((term) => matchesTerm(normalizedCode, term))) {
        return rule.key;
      }
    }
  }
  return null;
}

/**
 * Resolve o ícone final: escolha manual válida vence; senão, automático
 * pelo nome; senão, null (monograma).
 */
export function resolveMinistryIconKey(ministry: {
  label?: string | null;
  code?: string | null;
  icon?: string | null;
}): MinistryIconKey | null {
  if (isMinistryIconKey(ministry.icon)) return ministry.icon;
  return ministryIconKeyForName(ministry.label, ministry.code);
}

const STOP_WORDS = new Set([
  "de", "do", "da", "dos", "das", "e", "o", "a", "os", "as",
  "ministerio", "ministério", "equipe", "grupo", "departamento",
]);

/** Iniciais para o monograma de ministério sem ícone reconhecido. */
export function ministryMonogram(label?: string | null, code?: string | null): string {
  const words = normalizeMinistryName(label || "")
    .split(" ")
    .filter((w) => w && !STOP_WORDS.has(w));
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  const fromCode = normalizeMinistryName(code || "").replace(/ /g, "");
  return (fromCode.slice(0, 2) || "M").toUpperCase();
}
