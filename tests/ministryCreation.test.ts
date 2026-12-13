import { describe, expect, it } from "vitest";
import { suggestMinistryCode } from "../services/supabase/ministryCreation";

describe("suggestMinistryCode", () => {
  it("deriva sigla do nome removendo acentos", () => {
    expect(suggestMinistryCode("Mídia")).toBe("MIDIA");
    expect(suggestMinistryCode("Louvor Adultos")).toBe("LOUVOR-ADU");
  });

  it("limita a 10 caracteres sem hífen no fim", () => {
    const code = suggestMinistryCode("Intercessão e Oração da Madrugada");
    expect(code.length).toBeLessThanOrEqual(10);
    expect(code.endsWith("-")).toBe(false);
  });

  it("nome vazio ou só símbolos vira MIN", () => {
    expect(suggestMinistryCode("")).toBe("MIN");
    expect(suggestMinistryCode("!!!")).toBe("MIN");
  });
});
