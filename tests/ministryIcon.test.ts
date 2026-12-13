import { describe, expect, it } from "vitest";
import {
  isMinistryIconKey,
  ministryIconKeyForName,
  ministryMonogram,
  normalizeMinistryName,
  resolveMinistryIconKey,
} from "../utils/ministryIcon";

describe("ministryIconKeyForName", () => {
  it("reconhece os ministérios mais comuns, com acento e caixa variados", () => {
    expect(ministryIconKeyForName("Louvor")).toBe("louvor");
    expect(ministryIconKeyForName("MÍDIA")).toBe("midia");
    expect(ministryIconKeyForName("Ministério Infantil")).toBe("infantil");
    expect(ministryIconKeyForName("Intercessão")).toBe("intercessao");
    expect(ministryIconKeyForName("Recepção")).toBe("recepcao");
    expect(ministryIconKeyForName("Dança")).toBe("danca");
    expect(ministryIconKeyForName("Jovens")).toBe("jovens");
    expect(ministryIconKeyForName("Som")).toBe("som");
    expect(ministryIconKeyForName("Projeção")).toBe("projecao");
  });

  it("nome composto pega o termo mais específico, não o genérico", () => {
    expect(ministryIconKeyForName("Mídia do Louvor")).toBe("midia");
    expect(ministryIconKeyForName("Louvor Kids")).toBe("infantil");
    expect(ministryIconKeyForName("Equipe de Som e Iluminação")).toBe("som");
    expect(ministryIconKeyForName("Ministério de Casais")).toBe("casais");
    expect(ministryIconKeyForName("Células de Jovens")).toBe("jovens");
  });

  it("cobre os demais tipos pedidos", () => {
    expect(ministryIconKeyForName("Teatro")).toBe("teatro");
    expect(ministryIconKeyForName("Adolescentes")).toBe("adolescentes");
    expect(ministryIconKeyForName("Mulheres")).toBe("mulheres");
    expect(ministryIconKeyForName("Homens")).toBe("homens");
    expect(ministryIconKeyForName("Idosos")).toBe("idosos");
    expect(ministryIconKeyForName("Diaconato")).toBe("diaconato");
    expect(ministryIconKeyForName("EBD")).toBe("ensino");
    expect(ministryIconKeyForName("Missões")).toBe("missoes");
    expect(ministryIconKeyForName("Estacionamento")).toBe("estacionamento");
    expect(ministryIconKeyForName("Limpeza")).toBe("limpeza");
    expect(ministryIconKeyForName("Cantina")).toBe("cozinha");
    expect(ministryIconKeyForName("Célula")).toBe("celula");
    expect(ministryIconKeyForName("Secretaria")).toBe("secretaria");
    expect(ministryIconKeyForName("Tesouraria")).toBe("tesouraria");
  });

  it("não casa pedaço de outra palavra", () => {
    // "som" dentro de "sombra" e "adm" dentro de "admirável" não contam
    expect(ministryIconKeyForName("Sombra e Luz")).toBe("iluminacao");
    expect(ministryIconKeyForName("Admirável")).toBeNull();
  });

  it("usa a sigla quando o nome não diz nada", () => {
    expect(ministryIconKeyForName("Equipe Alfa", "MIDIA")).toBe("midia");
    expect(ministryIconKeyForName("", "LOUVOR")).toBe("louvor");
  });

  it("nome desconhecido retorna null para virar monograma", () => {
    expect(ministryIconKeyForName("Ministério Betel")).toBeNull();
    expect(ministryIconKeyForName("")).toBeNull();
    expect(ministryIconKeyForName(null, null)).toBeNull();
  });
});

describe("resolveMinistryIconKey", () => {
  it("escolha manual válida vence o automático", () => {
    expect(resolveMinistryIconKey({ label: "Louvor", icon: "midia" })).toBe("midia");
  });

  it("escolha manual inválida cai no automático", () => {
    expect(resolveMinistryIconKey({ label: "Louvor", icon: "banana" })).toBe("louvor");
    expect(resolveMinistryIconKey({ label: "Louvor", icon: null })).toBe("louvor");
  });
});

describe("ministryMonogram", () => {
  it("iniciais das palavras significativas", () => {
    expect(ministryMonogram("Ministério Betel")).toBe("BE");
    expect(ministryMonogram("Casa de Oração Betânia")).toBe("CO");
    expect(ministryMonogram("Ágape")).toBe("AG");
  });

  it("cai na sigla e depois em M", () => {
    expect(ministryMonogram("", "XYZ")).toBe("XY");
    expect(ministryMonogram("", "")).toBe("M");
  });
});

describe("normalizeMinistryName e isMinistryIconKey", () => {
  it("remove acentos e separadores", () => {
    expect(normalizeMinistryName("  Mídia & Projeção! ")).toBe("midia projecao");
  });

  it("valida chaves conhecidas", () => {
    expect(isMinistryIconKey("louvor")).toBe(true);
    expect(isMinistryIconKey("building")).toBe(false);
    expect(isMinistryIconKey(null)).toBe(false);
  });
});
