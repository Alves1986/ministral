import { describe, expect, it } from "vitest";
import {
  shouldShowUnpublishedScheduleNotice,
  unpublishedScheduleMonthLabel,
} from "../utils/unpublishedScheduleNotice";

describe("aviso de escala montada mas não liberada", () => {
  it("líder/admin com mês não liberado e atribuições vê o aviso", () => {
    expect(
      shouldShowUnpublishedScheduleNotice({
        isAdmin: true,
        isPublished: false,
        assignmentCount: 348,
      }),
    ).toBe(true);
  });

  it("membro comum não vê o aviso nem o rascunho", () => {
    expect(
      shouldShowUnpublishedScheduleNotice({
        isAdmin: false,
        isPublished: false,
        assignmentCount: 348,
      }),
    ).toBe(false);
  });

  it("mês liberado não mostra aviso", () => {
    expect(
      shouldShowUnpublishedScheduleNotice({
        isAdmin: true,
        isPublished: true,
        assignmentCount: 348,
      }),
    ).toBe(false);
  });

  it("mês sem atribuições não mostra aviso enganoso", () => {
    expect(
      shouldShowUnpublishedScheduleNotice({
        isAdmin: true,
        isPublished: false,
        assignmentCount: 0,
      }),
    ).toBe(false);
  });

  it("rótulo do mês em pt-BR a partir de YYYY-MM", () => {
    expect(unpublishedScheduleMonthLabel("2027-01")).toBe("janeiro de 2027");
    expect(unpublishedScheduleMonthLabel("2026-12")).toBe("dezembro de 2026");
  });
});
