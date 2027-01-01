/**
 * Aviso de escala montada mas ainda não liberada (rascunho sem a marca
 * __PUBLISHED__). Só liderança vê: membro comum não enxerga rascunho nem
 * o aviso, e mês liberado ou sem atribuições não gera aviso enganoso.
 */
export const shouldShowUnpublishedScheduleNotice = (params: {
  isAdmin: boolean;
  isPublished: boolean;
  assignmentCount: number;
}): boolean =>
  params.isAdmin && !params.isPublished && params.assignmentCount > 0;

/** "2027-01" -> "janeiro de 2027" (sem deslocamento de fuso). */
export const unpublishedScheduleMonthLabel = (monthStr: string): string => {
  const [year, month] = monthStr.split("-").map(Number);
  if (!year || !month) return monthStr;
  return new Date(year, month - 1, 1).toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
  });
};
