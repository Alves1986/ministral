export type Role = string;

export type ThemeMode = "light" | "dark" | "system";

export interface Organization {
  id: string;
  name: string;
  slug?: string;
  active?: boolean;
  logo_url?: string;
  logo_path?: string;
  createdAt?: string;
  userCount?: number;
  ministryCount?: number;
  ministries?: MinistryDef[];
  // Billing & Access Control
  plan_type?: "trial" | "pro" | "enterprise";
  billing_status?: "active" | "past_due" | "canceled" | "trial" | "trialing";
  trial_ends_at?: string;
  checkout_url?: string;
  access_locked?: boolean;
  stripe_customer_id?: string;
  stripe_subscription_id?: string;
  asaas_customer_id?: string;
  asaas_subscription_id?: string;
  payment_gateway?: "stripe" | "asaas";
  // AI Quotas & Control
  ai_enabled?: boolean;
  ai_tier?: "free" | "pro" | "enterprise" | "custom";
  ai_weekly_limit?: number;
  ai_bonus_credits?: number;
  ai_allowed_models?: "basic" | "all";
}

export type AIPlanTier = "free" | "pro" | "enterprise" | "custom";

export interface OrganizationAIQuotaConfig {
  organizationId: string;
  organizationName?: string;
  enabled: boolean;
  tier: AIPlanTier;
  weeklyLimit: number;
  bonusCredits: number;
  allowedModels: "basic" | "all";
  updatedAt?: string;
}

export interface OrganizationAIQuotaStatus extends OrganizationAIQuotaConfig {
  usedThisWeek: number;
  totalLimit: number;
  percentUsed: number;
  remaining: number;
  isExceeded: boolean;
  status: "normal" | "warning" | "exceeded" | "disabled";
}

export interface GlobalAIQuotaOverview {
  totalOrganizations: number;
  activeWithAI: number;
  freeTierCount: number;
  proTierCount: number;
  enterpriseTierCount: number;
  totalGlobalLimit: number;
  totalGlobalUsedThisWeek: number;
  globalPercentUsed: number;
  exceededOrgsCount: number;
  warningOrgsCount: number;
}

export interface NotificationSettings {
  scale_day: { enabled: boolean; hour: number };
  eve_reminder: { enabled: boolean; hour: number; days_before: number };
  window_open: { enabled: boolean; hour: number };
  window_close: { enabled: boolean; hour: number };
  schedule_publish: { enabled: boolean; hour: number };
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  scale_day: { enabled: true, hour: 8 },
  eve_reminder: { enabled: false, hour: 18, days_before: 1 },
  window_open: { enabled: true, hour: 9 },
  window_close: { enabled: true, hour: 10 },
  schedule_publish: { enabled: true, hour: 12 },
};

export interface MinistryDef {
  id: string;
  code: string;
  label: string;
  /** Chave do ícone manual (utils/ministryIcon). Null/ausente = automático pelo nome. */
  icon?: string | null;
  enabledTabs?: string[];
  enabled_tabs?: string[];
  organizationId?: string;
  qrCodeUrl?: string;
  socialLinkUrl?: string;
  reminderHour?: number;
  reminder_hour?: number;
  notificationSettings?: NotificationSettings;
  notification_settings?: NotificationSettings;
}

export interface MemberMap {
  [role: string]: string[];
}

export interface ScheduleMap {
  [key: string]: string;
}

export interface AttendanceMap {
  [key: string]: boolean;
}

export interface CustomEvent {
  id: string;
  title: string;
  date: string;
  time: string;
  iso: string;
  organizationId?: string;
}

export interface AvailabilityMap {
  [memberName: string]: string[];
}

export interface AvailabilityNotesMap {
  [key: string]: string;
}

export interface MinistrySettings {
  id?: string;
  organizationMinistryId?: string;
  displayName: string;
  roles: string[];
  availabilityStart?: string;
  availabilityEnd?: string;
  availabilityReopenUntil?: string;
  availabilityReopenMonth?: string;
  reminderHour?: number;
  youtubeApiKey?: string;
  practicalGuidelines?: string;
  organizationId?: string;
  qrCodeUrl?: string;
  socialLinkUrl?: string;
  quickAccessItems?: string[];
  notificationSettings?: NotificationSettings;
}

export interface AppNotification {
  id: string;
  type: "info" | "success" | "warning" | "alert" | "join_request";
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  actionLink?: string;
  ministryId?: string;
  ministryName?: string;
  organizationId?: string;
  targetUserId?: string;
}

export interface Announcement {
  id: string;
  title: string;
  message: string;
  type: "info" | "success" | "warning" | "alert";
  timestamp: string;
  expirationDate?: string;
  author: string;
  authorId?: string;
  createdBy?: string;
  externalLink?: string;
  isPinned?: boolean;
  readBy: { userId: string; name: string; timestamp: string }[];
  likedBy: { userId: string; name: string; timestamp: string }[];
  organizationId?: string;
}

export interface ScheduleIssue {
  type: "error" | "warning" | "info";
  message: string;
  suggestedReplacement?: string;
}

export interface ScheduleAnalysis {
  [key: string]: ScheduleIssue;
}

export const ALL_TABS = [
  "dashboard",
  "announcements",
  "calendar",
  "availability",
  "swaps",
  "repertoire",
  "ranking",
  "history",
  "settings",
  "schedule-editor",
  "monthly-report",
  "repertoire-manager",
  "report",
  "event-rules",
  "schedule-rules",
  "plan",
  "send-announcements",
  "members",
  "super-admin",
  "advanced-ai",
  "support-admin",
  // Super Admin exclusive tabs
  "sa-organizations",
  "sa-telemetry",
  "sa-broadcast",
  "sa-billing",
  "sa-payments",
  "sa-users",
  "sa-support",
  "sa-audit",
  "sa-quotas",
  "support-admin",
];

export const DEFAULT_TABS = [...ALL_TABS];

export interface GlobalConflict {
  ministryId: string;
  eventIso: string;
  role: string;
}

export interface GlobalConflictMap {
  [normalizedMemberName: string]: GlobalConflict[];
}

export interface SwapRequest {
  id: string;
  ministryId: string;
  requesterName: string;
  requesterId?: string;
  role: string;
  eventIso: string;
  eventTitle: string;
  status: "pending" | "completed" | "cancelled";
  createdAt: string;
  takenByName?: string;
  organizationId?: string;
  reason?: string;
  origin?: "app" | "whatsapp_text" | "whatsapp_typebot";
}

export interface RepertoireItem {
  id: string;
  title: string;
  link: string;
  date: string;
  observation?: string | null;
  addedBy: string;
  createdAt?: string;
  content?: string;
  key?: string;
  organizationId?: string;
  isFromWorship?: boolean;
  eventRuleId?: string | null;
  eventRuleTitle?: string | null;
  eventRuleTime?: string | null;
}

export interface User {
  id?: string;
  email?: string;
  username?: string;
  name: string;
  avatar_url?: string;
  access_role: "admin" | "member";
  ministryId?: string;
  allowedMinistries?: string[];
  organizationId?: string;
  isSuperAdmin?: boolean;
  isOrgAdmin?: boolean;
  isPro?: boolean;
  isEnterprise?: boolean;
  whatsapp?: string;
  birthDate?: string;
  ministry_functions?: string[];
  createdAt?: string;
  // Trial info
  trialDaysLeft?: number | null;
  isInEnterpriseTrial?: boolean;
}

export interface AuthenticatedUser extends User {
  id: string;
  organizationId: string;
  ministryId: string;
}

export interface TeamMemberProfile {
  id: string;
  name: string;
  email?: string;
  whatsapp?: string;
  birthDate?: string;
  avatar_url?: string;
  ministry_functions?: string[]; // Funcoes vindas de ministry_members.functions (mapeado pelo fetchMinistryMembers)
  createdAt?: string;
  isAdmin?: boolean;
  organizationId?: string;
}

export interface AppState {
  organizationId: string | null;
  ministryId: string | null;
  currentUser: User | null;
  currentMonth: string;
  members: MemberMap;
  schedule: ScheduleMap;
  attendance: AttendanceMap;
  customEvents: CustomEvent[];
  availability: AvailabilityMap;
  roles: string[];
  theme: "light" | "dark";
  sidebarOpen: boolean;
}

export interface RankingHistoryItem {
  id: string;
  date: string;
  description: string;
  points: number;
  type:
    | "assignment"
    | "swap_assumed"
    | "availability"
    | "checkin_miss"
    | "profile_complete"
    | "month_complete"
    | "streak_bonus"
    | "announcement_read"
    | "announcement_like"
    | "redeem"
    | "manual_adjust";
}

export interface RankingEntry {
  memberId: string;
  name: string;
  avatar_url?: string;
  points: number;
  stats: {
    confirmedEvents: number;
    swapsAssumed: number;
    checkinMisses: number;
    streakBonuses: number;
    announcementsRead: number;
    announcementsLiked: number;
  };
  gloryCoinBalance: number; // saldo atual
  gloryCoinEarned: number; // total historico ganho no ano
  history: RankingHistoryItem[];
}

export const DEFAULT_ROLES: Record<string, string[]> = {
  midia: [
    "Projeção",
    "Transmissão",
    "Fotografia",
    "Stories",
    "Câmera Móvel",
    "Apresentador(a)",
  ],
  louvor: [
    "Ministro",
    "Vocal",
    "Violão",
    "Guitarra",
    "Bateria",
    "Baixo",
    "Teclado",
    "Mesa de Som",
  ],
  infantil: ["Lanche", "Professor 03–06", "Professor 07–11"],
  danca: ["Dança"],
  default: ["Membro"],
};

export interface WhatsAppSettings {
  id: string;
  org_id: string;
  enabled: boolean;
  send_days_before: number;
  send_time: string;
  updated_at: string;
}
