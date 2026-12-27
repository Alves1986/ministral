// @ts-nocheck — lógica pura; runtime não checado pelo tsc.
import { describe, it, expect } from "vitest";
import { generateScheduleLocally } from "../services/aiOrchestrator";
import { completeScheduleFill } from "../services/aiScheduleService";

// Caso do Anderson (27/12/2026): janeiro, vocal faltando muito, Gerar
// Automático retornou zero enquanto o Equilibrar preenchia as vagas vazias.
const base = {
  occurrences: [
    { date: "2027-01-03", time: "19:30", ruleId: "r1", title: "Culto" },
    { date: "2027-01-10", time: "19:30", ruleId: "r1", title: "Culto" },
  ],
  roles: ["Vocal 1", "Vocal 2"],
  members: [
    { id: "v1", name: "Vocal Um", functions: ["Vocal"] },
    { id: "v2", name: "Vocal Dois", functions: ["Vocal"] },
    { id: "v3", name: "Vocal Três", functions: ["Vocal"] },
    { id: "s1", name: "Som Um", functions: ["Som"] },
  ],
  availability: { v1: [], v2: [], v3: [], s1: [] },
  existingAssignments: [],
  mode: "fill",
};

describe("fillSchedule com vagas vazias", () => {
  it("preenche vaga Vocal vazia representada como linha com member_id nulo", () => {
    const out = generateScheduleLocally({
      ...base,
      occurrences: [base.occurrences[0]],
      roles: ["Vocal 1"],
      existingAssignments: [
        { event_rule_id: "r1", event_date: "2027-01-03", role: "Vocal 1", member_id: null },
      ],
    });
    expect(out).toHaveLength(1);
    expect(out[0].role).toBe("Vocal 1");
    expect(out[0].member_id).toBeTruthy();
  });

  it("preenche Vocal 1 e Vocal 2 vazios com pessoas diferentes, equilibrando a carga", () => {
    const out = generateScheduleLocally({
      ...base,
      existingAssignments: [
        // v1 já carregado em outro evento do mês: deve ser o último da fila
        { event_rule_id: "r9", event_date: "2027-01-02", role: "Vocal 1", member_id: "v1" },
        { event_rule_id: "r9", event_date: "2027-01-09", role: "Vocal 1", member_id: "v1" },
        { event_rule_id: "r1", event_date: "2027-01-03", role: "Vocal 1", member_id: null },
        { event_rule_id: "r1", event_date: "2027-01-03", role: "Vocal 2", member_id: null },
      ],
    });
    const jan3 = out.filter((a) => a.event_date === "2027-01-03");
    expect(jan3.map((a) => a.role).sort()).toEqual(["Vocal 1", "Vocal 2"]);
    expect(new Set(jan3.map((a) => a.member_id)).size).toBe(2);
    expect(jan3.map((a) => a.member_id)).not.toContain("v1");
    // Segundo evento também preenchido, sem repetir a mesma pessoa nas duas vagas
    const jan10 = out.filter((a) => a.event_date === "2027-01-10");
    expect(jan10).toHaveLength(2);
    expect(new Set(jan10.map((a) => a.member_id)).size).toBe(2);
  });

  it("não duplica nem troca vaga já preenchida com membro", () => {
    const out = generateScheduleLocally({
      ...base,
      occurrences: [base.occurrences[0]],
      existingAssignments: [
        { event_rule_id: "r1", event_date: "2027-01-03", role: "Vocal 1", member_id: "v1" },
      ],
    });
    expect(out.filter((a) => a.role === "Vocal 1")).toHaveLength(0);
    expect(out.filter((a) => a.role === "Vocal 2")).toHaveLength(1);
    expect(out[0].member_id).not.toBe("v1");
  });

  it("não escolhe inelegível: sem função vocal, ausente no dia ou já no evento", () => {
    const out = generateScheduleLocally({
      ...base,
      occurrences: [base.occurrences[0]],
      roles: ["Vocal 1", "Som"],
      availability: { v1: ["2027-01-03"], v2: [], v3: [], s1: [] },
      existingAssignments: [
        { event_rule_id: "r1", event_date: "2027-01-03", role: "Som", member_id: "v2" },
      ],
    });
    const vocal = out.filter((a) => a.role === "Vocal 1");
    expect(vocal).toHaveLength(1);
    expect(vocal[0].member_id).toBe("v3"); // v1 ausente, v2 já no evento, s1 sem função
  });
});

describe("completeScheduleFill (IA vazia/parcial não bloqueia o preenchimento)", () => {
  it("IA retornando [] cai no preenchimento local e preenche o vocal", () => {
    const out = completeScheduleFill(
      {
        ...base,
        occurrences: [base.occurrences[0]],
        existingAssignments: [
          { event_rule_id: "r1", event_date: "2027-01-03", role: "Vocal 1", member_id: null },
          { event_rule_id: "r1", event_date: "2027-01-03", role: "Vocal 2", member_id: null },
        ],
      },
      []
    );
    expect(out).toHaveLength(2);
    expect(new Set(out.map((a) => a.member_id)).size).toBe(2);
  });

  it("IA parcial é complementada nas vagas restantes, sem duplicar a sugerida", () => {
    const suggestion = {
      event_rule_id: "r1",
      event_date: "2027-01-03",
      role: "Vocal 1",
      member_id: "v2",
    };
    const out = completeScheduleFill(
      { ...base, occurrences: [base.occurrences[0]] },
      [suggestion, { ...suggestion, member_id: "v3" }] // duplicada na mesma vaga
    );
    expect(out.filter((a) => a.role === "Vocal 1")).toEqual([suggestion]);
    expect(out.filter((a) => a.role === "Vocal 2")).toHaveLength(1);
    expect(out.find((a) => a.role === "Vocal 2").member_id).not.toBe("v2");
  });

  it("sugestão inválida da IA é descartada e a vaga é preenchida localmente", () => {
    const out = completeScheduleFill(
      { ...base, occurrences: [base.occurrences[0]], roles: ["Vocal 1"] },
      [{ event_rule_id: "r1", event_date: "2027-01-03", role: "Vocal 1", member_id: "s1" }]
    );
    expect(out).toHaveLength(1);
    expect(out[0].member_id).not.toBe("s1");
  });
});
