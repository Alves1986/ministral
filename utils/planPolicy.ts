export type PlanType = "trial" | "pro" | "enterprise";

export const DEFAULT_NEW_ORG_PLAN: PlanType = "enterprise";
export const DEFAULT_TRIAL_MONTHS = 3;

export const PLAN_LIMITS: Record<PlanType, {
  ministries: number;
  membersPerMinistry: number;
  aiWeeklyLimit: number;
  aiAllowedModels: "basic" | "all";
}> = {
  trial: {
    ministries: 2,
    membersPerMinistry: 30,
    aiWeeklyLimit: 25,
    aiAllowedModels: "basic",
  },
  pro: {
    ministries: 3,
    membersPerMinistry: 50,
    aiWeeklyLimit: 150,
    aiAllowedModels: "all",
  },
  enterprise: {
    ministries: Infinity,
    membersPerMinistry: Infinity,
    aiWeeklyLimit: Infinity,
    aiAllowedModels: "all",
  },
};

export const FULL_ACCESS_TABS = [
  "repertoire",
  "schedule-rules",
  "monthly-report",
  "report",
  "advanced-ai",
] as const;

export function getPlanType(value?: string | null): PlanType {
  if (value === "pro" || value === "enterprise") return value;
  return "trial";
}

export function getPlanLimits(value?: string | null) {
  return PLAN_LIMITS[getPlanType(value)];
}

export function canUseFullOperationalFeatures(value?: string | null): boolean {
  // O Trial e Enterprise possuem experiência completa; os limites no trial antigo eram de volume.
  return true;
}

/**
 * Calcula a data de expiração do trial para uma nova organização (3 meses a partir da data de criação).
 */
export function calculateNewOrgTrialEndsAt(from: Date = new Date()): Date {
  const endsAt = new Date(from);
  endsAt.setMonth(endsAt.getMonth() + DEFAULT_TRIAL_MONTHS);
  return endsAt;
}

/**
 * Calcula os dias restantes para o término do trial da organização.
 */
export function getDaysRemainingInTrial(trialEndsAt?: string | null, now: Date = new Date()): number | null {
  if (!trialEndsAt) return null;
  const ends = new Date(trialEndsAt).getTime();
  const current = now.getTime();
  return Math.ceil((ends - current) / (1000 * 60 * 60 * 24));
}

/**
 * Verifica se o período de teste expirou.
 */
export function isTrialExpired(trialEndsAt?: string | null, now: Date = new Date()): boolean {
  if (!trialEndsAt) return false;
  return now.getTime() > new Date(trialEndsAt).getTime();
}
