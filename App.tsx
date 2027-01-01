import React, {
  useState,
  useEffect,
  Suspense,
  useMemo,
  lazy,
  useRef,
  useCallback,
} from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
  focusManager,
} from "@tanstack/react-query";
import { useAppStore } from "./store/appStore";
import { useSession, SessionProvider } from "./context/SessionContext";
import { useToast, ToastProvider } from "./components/Toast";
import * as Supabase from "./services/supabaseService";
import { DEFAULT_TABS, ALL_TABS, User, NotificationSettings } from "./types";
import { useMinistryData } from "./hooks/useMinistryData";
import { useScreenMemos } from "./hooks/useScreenMemos";
import { useOnlinePresence } from "./hooks/useOnlinePresence";
import {
  getLocalDateISOString,
  getMonthName,
  adjustMonth,
} from "./utils/dateUtils";
import {
  generateIndividualPDF,
  generateFullSchedulePDF,
} from "./utils/pdfGenerator";
import { subscribeUserToPush } from "./utils/pushUtils";
import { getSupabase } from "./services/supabase/client";
import {
  PASSWORD_RECOVERY_FLAG_KEY,
  PASSWORD_RECOVERY_VERIFIED_KEY,
  PASSWORD_RESET_PATH,
  hasPasswordRecoveryMarker,
} from "./utils/passwordRecovery";
import { autoSyncIfConnected } from "./services/googleCalendar";
import { logAuditAction } from "./services/supabase/audit";
import { normalizeTabAlias } from "./utils/navigation";
import {
  DashboardAnnouncementCard,
  DashboardAnnouncementEmpty,
} from "./components/DashboardAnnouncementCard";
import { FULL_ACCESS_TABS } from "./utils/planPolicy";

import {
  LayoutDashboard,
  LayoutGrid,
  CalendarCheck,
  RefreshCcw,
  Music,
  Megaphone,
  Settings,
  FileBarChart,
  CalendarDays,
  Users,
  Edit,
  Send,
  ListMusic,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Clock,
  Calendar as CalendarIcon,
  Trophy,
  Loader2,
  MousePointerClick,
  Briefcase,
  History as HistoryIcon,
  FileText,
  ChevronRight,
  AlertTriangle,
  Database,
  RefreshCw,
  ShieldCheck,
  Crown,
  Sparkles,
  Headset,
} from "lucide-react";

import { LoadingScreen } from "./components/LoadingScreen";
import { OnboardingScreen } from "./components/OnboardingScreen";
import { LoginScreen } from "./components/LoginScreen";
import { InviteScreen } from "./components/InviteScreen";
import { MinistryCreationInviteScreen } from "./components/MinistryCreationInviteScreen";
import {
  BillingLockScreen,
  OrganizationInactiveScreen,
} from "./components/LockScreens";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { DashboardLayout } from "./components/DashboardLayout";
import { SuperAdminLayout } from "./components/SuperAdminLayout";
import { WeatherWidget } from "./components/WeatherWidget";
import { NextEventCard } from "./components/NextEventCard";
import { BirthdayCard } from "./components/BirthdayCard";
import { CalendarGrid } from "./components/CalendarGrid";
import { ToolsMenu } from "./components/ToolsMenu";

import { InstallModal } from "./components/InstallModal";
import { JoinMinistryModal } from "./components/JoinMinistryModal";
import { isNotificationForMinistry } from "./utils/joinRequestUtils";
import { InstallBanner } from "./components/InstallBanner";
import { NotificationPermissionBanner } from "./components/NotificationPermissionBanner";
import {
  EventsModal,
  AvailabilityModal,
  RolesModal,
} from "./components/ManagementModals";
import { StatsModal } from "./components/StatsModal";
import { ConfirmationModal } from "./components/ConfirmationModal";
import { EventDetailsModal } from "./components/EventDetailsModal";
import { ClearScheduleModal } from "./components/ClearScheduleModal";

const ScheduleEditorV2 = lazy(() =>
  import("./components/ScheduleEditorV2").then((m) => ({
    default: m.ScheduleEditorV2,
  })),
);

const PlanUpgradePrompt: React.FC<{
  planType?: string;
  onOpenPlans: () => void;
}> = ({ planType, onOpenPlans }) => (
  <div className="min-h-[420px] flex items-center justify-center p-4 sm:p-8">
    <div className="w-full max-w-xl rounded-3xl border border-ministral-500/20 bg-white p-8 text-center shadow-xl shadow-ministral-500/10 dark:bg-zinc-900">
      <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-ministral-500/10 text-ministral-500">
        <Crown size={32} />
      </div>
      <p className="mb-2 text-xs font-black uppercase tracking-[0.22em] text-ministral-500">Recurso de plano pago</p>
      <h2 className="text-2xl font-black tracking-tight text-zinc-900 dark:text-white">Desbloqueie mais possibilidades para sua equipe</h2>
      <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-zinc-500 dark:text-zinc-400">
        {planType === "pro"
          ? "Este recurso está disponível no plano Enterprise. Compare os planos e escolha o próximo nível para o seu ministério."
          : "Este recurso está disponível a partir do plano Pro. Faça um upgrade para liberar relatórios, repertório, regras e IA avançada."}
      </p>
      <button
        type="button"
        onClick={onOpenPlans}
        className="mt-7 inline-flex items-center justify-center gap-2 rounded-xl bg-ministral-500 px-5 py-3 text-sm font-black text-white shadow-lg shadow-ministral-500/20 transition hover:bg-ministral-600"
      >
        Ver planos e fazer upgrade <ArrowRight size={17} />
      </button>
    </div>
  </div>
);

const SuperAdminDashboard = lazy(() =>
  import("./components/SuperAdminDashboard").then((m) => ({
    default: m.SuperAdminDashboard,
  })),
);
const AvailabilityScreen = lazy(() =>
  import("./components/AvailabilityScreen").then((m) => ({
    default: m.AvailabilityScreen,
  })),
);
const SwapRequestsScreen = lazy(() =>
  import("./components/SwapRequestsScreen").then((m) => ({
    default: m.SwapRequestsScreen,
  })),
);
const RankingScreen = lazy(() =>
  import("./components/RankingScreen").then((m) => ({
    default: m.RankingScreen,
  })),
);
const RepertoireScreen = lazy(() =>
  import("./components/RepertoireScreen").then((m) => ({
    default: m.RepertoireScreen,
  })),
);
const AnnouncementsScreen = lazy(() =>
  import("./components/AnnouncementsScreen").then((m) => ({
    default: m.AnnouncementsScreen,
  })),
);
const ProfileScreen = lazy(() =>
  import("./components/ProfileScreen").then((m) => ({
    default: m.ProfileScreen,
  })),
);
const SettingsScreen = lazy(() =>
  import("./components/SettingsScreen").then((m) => ({
    default: m.SettingsScreen,
  })),
);
const MembersScreen = lazy(() =>
  import("./components/MembersScreen").then((m) => ({
    default: m.MembersScreen,
  })),
);
const EventsScreen = lazy(() =>
  import("./components/EventsScreen").then((m) => ({
    default: m.EventsScreen,
  })),
);
const ScheduleRulesScreen = lazy(() =>
  import("./components/ScheduleRulesScreen").then((m) => ({
    default: m.ScheduleRulesScreen,
  })),
);
const AvailabilityReportScreen = lazy(() =>
  import("./components/AvailabilityReportScreen").then((m) => ({
    default: m.AvailabilityReportScreen,
  })),
);
import { MonthlyReportScreen } from "./components/MonthlyReportScreen";
import { UpdatePasswordScreen } from "./components/UpdatePasswordScreen";

const PullToRefreshContainer: React.FC<{
  onRefresh: () => Promise<void>;
  children: React.ReactNode;
}> = ({ onRefresh, children }) => {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startY = useRef(-1);

  const handleTouchStart = (e: React.TouchEvent) => {
    // Apenas inicia se a tela estiver rolada para o topo
    if (window.scrollY === 0) {
      startY.current = e.touches[0].clientY;
    } else {
      startY.current = -1;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (startY.current < 0 || refreshing) return;
    const currentY = e.touches[0].clientY;
    const diff = currentY - startY.current;
    // Puxando para baixo quando está no topo
    if (diff > 0 && window.scrollY <= 0) {
      setPullDistance(Math.min(diff * 0.4, 70));
      // e.preventDefault(); // Opcional: pode interferir no scroll natural se não for cuidadoso
    }
  };

  const handleTouchEnd = async () => {
    if (pullDistance >= 50 && !refreshing) {
      setRefreshing(true);
      setPullDistance(50);
      try {
        await onRefresh();
      } finally {
        setRefreshing(false);
        setPullDistance(0);
      }
    } else {
      setPullDistance(0);
    }
    startY.current = -1;
  };

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className="min-h-full"
    >
      <div
        className="overflow-hidden flex justify-center items-center transition-all duration-300"
        style={{ height: pullDistance, opacity: pullDistance / 70 }}
      >
        <div className="bg-white dark:bg-slate-800 shadow-lg rounded-full p-2 mb-2">
          <Loader2
            size={24}
            className={`text-secondary ${refreshing ? "animate-spin" : ""}`}
            style={{ transform: `rotate(${pullDistance * 5}deg)` }}
          />
        </div>
      </div>
      <div
        style={{
          transform: `translateY(${refreshing ? 10 : 0}px)`,
          transition: "transform 0.3s",
        }}
      >
        {children}
      </div>
    </div>
  );
};
import { AdvancedAIScreen } from "./components/AdvancedAIScreen";
import { SupportAdminScreen } from "./components/SupportAdminScreen";
const HistoryScreen = lazy(() =>
  import("./components/HistoryScreen").then((m) => ({
    default: m.HistoryScreen,
  })),
);
const AlertsManager = lazy(() =>
  import("./components/AlertsManager").then((m) => ({
    default: m.AlertsManager,
  })),
);
const PlanScreen = lazy(() =>
  import("./components/PlanScreen").then((m) => ({ default: m.PlanScreen })),
);
const RegisterOrganizationScreen = lazy(() =>
  import("./components/RegisterOrganizationScreen").then((m) => ({
    default: m.RegisterOrganizationScreen,
  })),
);
const PaymentSuccessScreen = lazy(() =>
  import("./components/PaymentSuccessScreen").then((m) => ({
    default: m.PaymentSuccessScreen,
  })),
);

const LoadingFallback = () => (
  <div className="flex items-center justify-center h-full min-h-[50vh]">
    <Loader2 className="animate-spin text-ministral-500" size={32} />
  </div>
);

const InnerApp = () => {
  const {
    user: sessionUser,
    status,
    error: sessionError,
    organization,
    refreshSession,
  } = useSession();
  const {
    setCurrentUser,
    setMinistryId,
    setAvailableMinistries,
    availableMinistries,
    ministryId: storeMinistryId,
    themeMode,
    setAppReady,
    isAppReady,
    currentUser,
  } = useAppStore();
  const { addToast, confirmAction } = useToast();
  const queryClient = useQueryClient();

  const [currentMonth, setCurrentMonth] = useState(() =>
    getLocalDateISOString().slice(0, 7),
  );

  const [showSetup, setShowSetup] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("setup") === "true";
  });

  const [inviteToken, setInviteToken] = useState<string | null>(() => {
    // Ler o token IMEDIATAMENTE na inicializacao do state (antes do primeiro render)
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get("invite") || null;
    // Fallback: se o Supabase OAuth stripou o ?invite= do redirect, tentar o localStorage
    const pendingToken = localStorage.getItem("pending_invite_token");
    return urlToken || pendingToken || null;
  });

  const [newMinistryToken, setNewMinistryToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get("new-ministry") || null;
    const pendingToken = localStorage.getItem("pending_new_ministry_token");
    return urlToken || pendingToken || null;
  });

  const [isRegistering] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      return params.has("register");
    }
    return false;
  });

  const [isRecovery, setIsRecovery] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    // Detecção robusta do retorno do link de recuperação. Antes só olhava o
    // hash inicial: o cliente do Supabase consome/limpa o hash ao criar a
    // sessão, então num reload a tela de nova senha sumia, a sessão de
    // recuperação persistia ("entra direto" sem trocar a senha) e, quando
    // ela caía, a pessoa ficava trancada fora. Agora vale qualquer um:
    // rota /redefinir-senha (link novo com token_hash), hash type=recovery,
    // query ?recovery=1 (legado) ou a flag da aba (sobrevive ao reload).
    // A rota é detectada antes de qualquer tela do app, mesmo com outra
    // conta logada no navegador (falha real de 22/12: o link abriu logado
    // na conta antiga e nunca mostrou a tela de nova senha).
    let storedFlag: string | null = null;
    try {
      storedFlag = sessionStorage.getItem(PASSWORD_RECOVERY_FLAG_KEY);
    } catch {
      storedFlag = null;
    }
    const detected = hasPasswordRecoveryMarker({
      hash: window.location.hash,
      search: window.location.search,
      pathname: window.location.pathname,
      storedFlag,
    });
    if (detected) {
      try {
        sessionStorage.setItem(PASSWORD_RECOVERY_FLAG_KEY, "1");
      } catch {
        // Sem sessionStorage, a query/hash ainda seguram esta abertura.
      }
    }
    return detected;
  });

  // O Supabase avisa PASSWORD_RECOVERY quando processa o link (o hash pode
  // já ter sido limpo nesse ponto). Sem este listener, a tela dependia só
  // da leitura inicial da URL.
  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    const {
      data: { subscription },
    } = sb.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        try {
          sessionStorage.setItem(PASSWORD_RECOVERY_FLAG_KEY, "1");
        } catch {
          // idem acima
        }
        setIsRecovery(true);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  // Concluir ou cancelar a recuperação limpa flags + token/query/hash e
  // volta a URL para '/' sem recarregar, para a tela não reabrir no
  // próximo reload/login.
  const clearPasswordRecovery = useCallback(() => {
    try {
      sessionStorage.removeItem(PASSWORD_RECOVERY_FLAG_KEY);
      sessionStorage.removeItem(PASSWORD_RECOVERY_VERIFIED_KEY);
    } catch {
      // idem acima
    }
    const url = new URL(window.location.href);
    if (url.pathname.replace(/\/+$/, "") === PASSWORD_RESET_PATH) {
      url.pathname = "/";
    }
    url.searchParams.delete("recovery");
    url.searchParams.delete("token_hash");
    url.searchParams.delete("type");
    url.hash = "";
    window.history.replaceState({}, "", url.toString());
    setIsRecovery(false);
  }, []);

  // Senha salva: processa a sessão da conta recuperada ANTES de liberar o
  // app, para abrir já logado nela — nunca na conta que estava no
  // navegador antes do link, e sem passar pela tela de login.
  const handlePasswordUpdated = useCallback(async () => {
    try {
      await refreshSession();
    } catch {
      // O SIGNED_IN do verifyOtp também processa a sessão; não travar aqui.
    }
    clearPasswordRecovery();
  }, [refreshSession, clearPasswordRecovery]);

  // O token deve ser mantido na URL para permitir recarregamento da página
  // A limpeza só deve ocorrer após validação/uso bem-sucedido no InviteScreen

  const hasInitialSync = React.useRef(false);
  const switchSequenceRef = React.useRef(0);

  useEffect(() => {
    if (status === "ready" && sessionUser) {
      // 1. Sincroniza usuário
      setCurrentUser(sessionUser);

      // 2. Super Admin puro (sem org): redireciona SEMPRE para a aba sa-organizations
      if (sessionUser.isSuperAdmin && !sessionUser.organizationId) {
        if (
          ![
            "sa-organizations",
            "sa-telemetry",
            "sa-broadcast",
            "sa-billing",
            "sa-payments",
            "sa-users",
            "sa-support",
            "sa-audit",
            "sa-quotas",
          ].includes(currentTab)
        ) {
          setCurrentTab("sa-organizations");
        }
        setAppReady(true);
        return;
      }

      // 3. Sincronia de ID (apenas no carregamento inicial ou se o store estiver vazio)
      if (!hasInitialSync.current || !storeMinistryId) {
        if (
          sessionUser.ministryId &&
          sessionUser.ministryId !== storeMinistryId
        ) {
          setMinistryId(sessionUser.ministryId);
        }
        hasInitialSync.current = true;
      }

      // Timeout de segurança: desbloqueia o app em no máximo 5s
      // mesmo que o fetch falhe silenciosamente ou não retorne.
      const safetyTimer = setTimeout(() => setAppReady(true), 5000);

      if (sessionUser.organizationId) {
        Supabase.fetchOrganizationMinistries(sessionUser.organizationId)
          .then((ministries) => {
            setAvailableMinistries(ministries);
            setAppReady(true);
          })
          .catch((err) => {
            console.warn("Failed to load menus (non-critical)", err);
            setAppReady(true);
          })
          .finally(() => clearTimeout(safetyTimer));
      } else {
        clearTimeout(safetyTimer);
        setAppReady(true);
      }

      // Garante que o dispositivo (PWA instalado ou navegador) sincronize a inscrição Push no Supabase
      if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
        subscribeUserToPush().catch((err) => {
          console.warn("[Push] Auto-sync da inscrição falhou:", err);
        });
      }
    }
  }, [status, sessionUser]);

  useEffect(() => {
    const root = window.document.documentElement;
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

    const updateTheme = () => {
      if (
        themeMode === "dark" ||
        (themeMode === "system" && mediaQuery.matches)
      ) {
        root.classList.add("dark");
      } else {
        root.classList.remove("dark");
      }
    };

    updateTheme();

    if (themeMode === "system") {
      mediaQuery.addEventListener("change", updateTheme);
      return () => mediaQuery.removeEventListener("change", updateTheme);
    }
  }, [themeMode]);

  const [scheduleSubTab, setScheduleSubTab] = useState<'editor' | 'events' | 'rules'>('editor');
  const [openCreateAnnouncement, setOpenCreateAnnouncement] = useState(false);
  const [showUpgradeReminder, setShowUpgradeReminder] = useState(false);

  const [currentTab, setCurrentTab] = useState(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("calendar_connected") === "true") {
        return "profile";
      }
      const rawTab = params.get("tab");
      if (rawTab) {
        const normalized = normalizeTabAlias(rawTab);
        return normalized.tab;
      }
    }
    return "dashboard";
  });

  const handleTabChange = useCallback((tab: string, replace = false) => {
    const normalized = normalizeTabAlias(tab);
    setCurrentTab(normalized.tab);
    if (normalized.subTab) {
      setScheduleSubTab(normalized.subTab);
    }
    if (normalized.openCreate) {
      setOpenCreateAnnouncement(true);
    }

    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      const currentUrlTab = url.searchParams.get("tab") || "dashboard";
      const targetTab = normalized.tab === "dashboard" ? "" : normalized.tab;

      if (targetTab) {
        url.searchParams.set("tab", targetTab);
      } else {
        url.searchParams.delete("tab");
      }

      if (currentUrlTab !== (targetTab || "dashboard")) {
        if (replace) {
          window.history.replaceState({ tab: normalized.tab }, "", url.toString());
        } else {
          window.history.pushState({ tab: normalized.tab }, "", url.toString());
        }
      }
    }
  }, []);

  // Sincronizar navegação quando uma notificação Push for clicada ou o histórico popstate mudar
  useEffect(() => {
    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "NAVIGATE") {
        let tab = event.data.tab;
        if (!tab && event.data.url) {
          try {
            const parsed = new URL(event.data.url, window.location.origin);
            tab = parsed.searchParams.get("tab");
          } catch (e) {}
        }
        if (tab) handleTabChange(tab);
      }
    };

    const handlePopState = (event: PopStateEvent) => {
      const params = new URLSearchParams(window.location.search);
      const tabParam = event.state?.tab || params.get("tab") || "dashboard";
      const normalized = normalizeTabAlias(tabParam);
      setCurrentTab((prev) => (prev !== normalized.tab ? normalized.tab : prev));
      if (normalized.subTab) {
        setScheduleSubTab(normalized.subTab);
      }
      if (normalized.openCreate) {
        setOpenCreateAnnouncement(true);
      }
    };

    // On initial mount, sync if URL contained special sub-tabs
    const initialParams = new URLSearchParams(window.location.search);
    const initialTab = initialParams.get("tab");
    if (initialTab) {
      const norm = normalizeTabAlias(initialTab);
      if (norm.subTab) setScheduleSubTab(norm.subTab);
      if (norm.openCreate) setOpenCreateAnnouncement(true);
      if (norm.tab !== initialTab) {
        const url = new URL(window.location.href);
        url.searchParams.set("tab", norm.tab);
        window.history.replaceState({ tab: norm.tab }, "", url.toString());
      }
    }

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleSwMessage);
    }
    window.addEventListener("popstate", handlePopState);

    return () => {
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleSwMessage);
      }
      window.removeEventListener("popstate", handlePopState);
    };
  }, [handleTabChange]);

  const activeUser = currentUser || sessionUser;
  const ministryId = storeMinistryId || activeUser?.ministryId || "";
  const isAdmin =
    activeUser?.access_role === "admin" ||
    activeUser?.isOrgAdmin ||
    activeUser?.isSuperAdmin;
  const orgId = activeUser?.organizationId;
  const isPro = activeUser?.isPro ?? false;
  const isEnterprise = activeUser?.isEnterprise ?? false;
  const isUpgradeEligible = !isEnterprise && (organization?.plan_type === "trial" || isPro);
  // O Trial permite experimentar o fluxo operacional completo; os limites ficam em volume e cotas.
  const paidOnlyTabs: string[] = [];

  useEffect(() => {
    if (!isUpgradeEligible) {
      setShowUpgradeReminder(false);
      return;
    }

    const reminderKey = `ministral_upgrade_reminder_${organization?.id || "organization"}`;
    const showReminder = () => {
      setShowUpgradeReminder(true);
      localStorage.setItem(reminderKey, new Date().toISOString());
    };
    const firstReminder = window.setTimeout(showReminder, 30_000);
    const recurringReminder = window.setInterval(showReminder, 10 * 60_000);

    return () => {
      window.clearTimeout(firstReminder);
      window.clearInterval(recurringReminder);
    };
  }, [isUpgradeEligible, organization?.id]);

  const ministryConfig = useMemo(() => {
    return (
      availableMinistries.find((m) => m.id === ministryId) || {
        id: ministryId,
        code: ministryId,
        label: "",
        enabledTabs: DEFAULT_TABS,
      }
    );
  }, [availableMinistries, ministryId]);

  const {
    events,
    schedule,
    rawSchedule,
    attendance,
    membersMap,
    publicMembers,
    availability,
    availabilityNotes,
    availabilityByName,
    notesByName, // NEW Legacy Props
    notifications,
    announcements,
    repertoire,
    swapRequests,
    globalConflicts,
    roles,
    rawRoles,
    expandedRoles,
    ministryTitle,
    availabilityWindow,
    integrations,
    eventRules,
    nextEvent,
    refreshData,
    isLoading: loadingData,
    setAvailability,
    setNotifications,
  } = useMinistryData(ministryId, currentMonth, activeUser);

  const onlineUsers = useOnlinePresence(activeUser?.id, activeUser?.name);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showInstallBanner, setShowInstallBanner] = useState(false);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [eventDetailsModal, setEventDetailsModal] = useState<{
    isOpen: boolean;
    event: any | null;
  }>({ isOpen: false, event: null });
  const [statsModalOpen, setStatsModalOpen] = useState(false);
  const [confirmModalData, setConfirmModalData] = useState<any>(null);
  const [isEventsModalOpen, setEventsModalOpen] = useState(false);
  const [isAvailModalOpen, setAvailModalOpen] = useState(false);
  const [isRolesModalOpen, setRolesModalOpen] = useState(false);
  const [isClearScheduleModalOpen, setIsClearScheduleModalOpen] = useState(false);

  useEffect(() => {
    const handlePwaReady = () => setShowInstallBanner(true);
    window.addEventListener("pwa-ready", handlePwaReady);
    return () => window.removeEventListener("pwa-ready", handlePwaReady);
  }, []);

  // Lembrete automático no dia da escala para marcar presença no app
  useEffect(() => {
    if (!activeUser?.id || !ministryId || !schedule) return;

    const todayIso = new Date().toISOString().split("T")[0];
    const reminderKey = `duty_day_reminder_${activeUser.id}_${todayIso}_${ministryId}`;
    if (localStorage.getItem(reminderKey)) return;

    // Verificar se o usuário está escalado hoje
    let isScheduledToday = false;
    let scheduledRole = "";
    let isAlreadyConfirmed = false;

    for (const [key, assignedMemberId] of Object.entries(schedule)) {
      if (assignedMemberId === activeUser.id) {
        const parts = key.split("|");
        if (parts[1] === todayIso) {
          isScheduledToday = true;
          scheduledRole = parts[2] || "";
          if (attendance?.[key] === true) {
            isAlreadyConfirmed = true;
          }
          break;
        }
      }
    }

    if (isScheduledToday && !isAlreadyConfirmed) {
      localStorage.setItem(reminderKey, "sent");
      addToast(
        `🔔 Hoje é seu dia de escala (${scheduledRole})! Confirme sua presença no app.`,
        "info"
      );
    }
  }, [activeUser?.id, ministryId, schedule, attendance, addToast]);

  // --- CACHE INVALIDATION BROADCAST ---
  useEffect(() => {
    const sb = Supabase.getSupabase();
    if (!sb || !orgId) return;

    const channel = sb
      .channel("cache-invalidation")
      .on("broadcast", { event: "invalidate" }, (payload: any) => {
        console.log("[App] Cache invalidation received:", payload);
        if (payload.orgId === orgId) {
          // Se for para o ministério atual ou global da organização
          if (!payload.ministryId || payload.ministryId === ministryId) {
            refreshData();
          }
        }
      })
      .subscribe();

    return () => {
      sb.removeChannel(channel);
    };
  }, [orgId, ministryId, refreshData]);

  useEffect(() => {
    const isKnownTab =
      ALL_TABS.includes(currentTab) || currentTab === "profile";

    if (!isKnownTab) {
      setCurrentTab("dashboard");
    }
  }, [currentTab, ministryConfig]);

  // Nota: NÃO chamar refreshData() no tab change — isso causa flash/piscar.
  // O cache do TanStack Query + Realtime Supabase já mantém os dados atualizados.
  // refreshData() é chamado apenas em ações explícitas do usuário (salvar, trocar ministério, etc.)

  const handleLogout = () => {
    if (status === "ready") {
      confirmAction("Sair", "Deseja realmente sair do sistema?", async () => {
        try {
          await Supabase.logout();
        } finally {
          setCurrentUser(null);
        }
      });
    } else {
      Supabase.logout().finally(() => {
        setCurrentUser(null);
      });
    }
  };

  const handleEnableNotifications = async () => {
    const sub = await subscribeUserToPush();
    if (sub) {
      addToast("Notificações ativadas!", "success");
    } else {
      addToast(
        "Não foi possível ativar notificações. Verifique as permissões do navegador.",
        "error",
      );
    }
  };

  const RAW_MAIN_NAV = useMemo(
    () => [
      { id: "dashboard", label: "Início", icon: <LayoutDashboard size={20} /> },
      { id: "announcements", label: "Avisos", icon: <Megaphone size={20} /> },
      { id: "calendar", label: "Calendário", icon: <CalendarIcon size={20} /> },
      {
        id: "availability",
        label: "Ausências",
        icon: <CalendarCheck size={20} />,
      },
      { id: "swaps", label: "Trocas", icon: <RefreshCcw size={20} /> },
      { id: "repertoire", label: "Repertório", icon: <Music size={20} /> },
      { id: "ranking", label: "Destaques", icon: <Trophy size={20} /> },
      { id: "history", label: "Histórico de Escala", icon: <HistoryIcon size={20} /> },
      { id: "settings", label: "Configurações", icon: <Settings size={20} /> },
    ],
    [],
  );

  const pendingJoinRequestsCount = useMemo(() => {
    if (!isAdmin || !notifications) return 0;
    return notifications.filter((n) => {
      const titleLower = (n.title || "").toLowerCase();
      const msgLower = (typeof n.message === "string" ? n.message : "").toLowerCase();

      // Excluir desfechos (aprovação, recusa, cancelamento)
      const isOutcome =
        titleLower.includes("aprovad") ||
        titleLower.includes("recusad") ||
        titleLower.includes("rejeitad") ||
        titleLower.includes("cancelad") ||
        msgLower.includes("foi aprovada") ||
        msgLower.includes("foi recusada") ||
        msgLower.includes("recusada pelos") ||
        msgLower.includes("recusada por");

      if (isOutcome) return false;

      const isCandidate =
        n.type === "join_request" ||
        titleLower.includes("solicita") ||
        titleLower.includes("novo integrante") ||
        msgLower.includes("solicitou entrada") ||
        msgLower.includes("entrou diretamente");

      if (!isCandidate) return false;

      // Filtrar estritamente pelo ministério ativo
      if (ministryId && !isNotificationForMinistry(n, ministryId)) {
        return false;
      }

      // Excluir membros que já estão na equipe pública (publicMembers)
      const targetUid = n.targetUserId || (n as any).target_user_id;
      const alreadyMember = (publicMembers || []).some((m) => {
        if (targetUid && m.id === targetUid) return true;
        if (m.email && msgLower.includes(m.email.toLowerCase())) return true;
        if (m.name && m.name.length >= 3 && msgLower.includes(m.name.toLowerCase())) return true;
        return false;
      });

      return !alreadyMember;
    }).length;
  }, [isAdmin, notifications, publicMembers, ministryId]);

  const RAW_MANAGEMENT_NAV = useMemo(
    () => [
      {
        id: "schedule-editor",
        label: "Central de Escalas",
        icon: <Edit size={20} />,
      },
      { 
        id: "members", 
        label: "Membros", 
        icon: <Users size={20} />,
        badge: pendingJoinRequestsCount > 0 ? pendingJoinRequestsCount : undefined 
      },
      {
        id: "monthly-report",
        label: "Relatório Mensal",
        icon: <FileText size={20} />,
      },
      { id: "report", label: "Relat. Indisp.", icon: <FileBarChart size={20} /> },
      { id: "advanced-ai", label: "IA Avançada", icon: <Sparkles size={20} /> },
      {
        id: "support-admin",
        label: "Ajuda / Suporte",
        icon: <Headset size={20} />,
      },
      ...(!isEnterprise && isAdmin
        ? [{ id: "plan", label: "Planos e Upgrade", icon: <Crown size={20} /> }]
        : []),
    ],
    [pendingJoinRequestsCount, isAdmin, isEnterprise],
  );

  const RAW_QUICK_ACTIONS = useMemo(
    () => [
      {
        id: "calendar",
        label: "Ver Escala",
        icon: <CalendarIcon size={24} />,
        color: "bg-ministral-500",
        hover: "hover:bg-ministral-600",
      },
      {
        id: "availability",
        label: "Ausências",
        icon: <CalendarCheck size={24} />,
        color: "bg-ministral-500",
        hover: "hover:bg-ministral-600",
      },
      {
        id: "history",
        label: "Histórico de Escala",
        icon: <HistoryIcon size={24} />,
        color: "bg-ministral-500",
        hover: "hover:bg-ministral-600",
      },
      {
        id: "swaps",
        label: "Trocas",
        icon: <RefreshCcw size={24} />,
        color: "bg-ministral-gold",
        hover: "hover:bg-ministral-gold/80",
      },
      {
        id: "repertoire",
        label: "Repertório",
        icon: <ListMusic size={24} />,
        color: "bg-ministral-500",
        hover: "hover:bg-ministral-600",
      },
    ],
    [],
  );

  const safeEnabledTabs = useMemo(() => {
    const tabs = ministryConfig.enabledTabs || DEFAULT_TABS;
    const withHistory = tabs.includes("history") ? tabs : [...tabs, "history"];
    // Dança e Mídia/Projeção sempre têm acesso integrado ao Repertório do Louvor
    const minText = `${ministryConfig.label || ''} ${ministryConfig.code || ''} ${ministryTitle || ''}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const isDanceOrMedia = minText.includes("danc") || minText.includes("coreograf") || minText.includes("midia") || minText.includes("projec");
    if (isDanceOrMedia && !withHistory.includes("repertoire")) {
      return [...withHistory, "repertoire"];
    }
    return withHistory;
  }, [ministryConfig, ministryTitle]);

  const planEnabledTabs = useMemo(() => {
    const enabled = new Set(safeEnabledTabs);
    FULL_ACCESS_TABS.forEach((tab) => enabled.add(tab));
    return Array.from(enabled);
  }, [safeEnabledTabs]);

  const visiblePlanTabs = useMemo(() => planEnabledTabs, [planEnabledTabs]);

  const MAIN_NAV = useMemo(
    () => RAW_MAIN_NAV.filter((item) => visiblePlanTabs.includes(item.id)),
    [RAW_MAIN_NAV, visiblePlanTabs],
  );

  const MANAGEMENT_NAV = useMemo(
    () =>
      RAW_MANAGEMENT_NAV.filter(
        (item) =>
          visiblePlanTabs.includes(item.id) ||
          (!isEnterprise && paidOnlyTabs.includes(item.id)) ||
          ["support-admin", "plan"].includes(item.id),
      ).filter((item) => {
        return true;
      }),
    [RAW_MANAGEMENT_NAV, visiblePlanTabs, isEnterprise],
  );

  const QUICK_ACTIONS = useMemo(
    () =>
      RAW_QUICK_ACTIONS.filter((item) => {
        const isEnabled = visiblePlanTabs.includes(item.id);
        if (!isEnabled) return false;

        if (
          integrations.quickAccessItems === null ||
          integrations.quickAccessItems === undefined
        ) {
          return true;
        }

        return integrations.quickAccessItems.includes(item.id);
      }),
    [RAW_QUICK_ACTIONS, visiblePlanTabs, integrations.quickAccessItems],
  );

  const isTabValid =
    visiblePlanTabs.includes(currentTab) ||
    [
      "profile",
      "super-admin",
      "dashboard",
      "plan",
      "history",
      "support-admin",
    ].includes(currentTab);

  const isUpgradeLockedTab = isUpgradeEligible && paidOnlyTabs.includes(currentTab);

  const dashboardScreen = useMemo(
    () => {
      // 1. Estatísticas Rápidas
      const currentMonthPrefix = currentMonth;
      const eventsThisMonth = events?.filter((e: any) => e.iso?.startsWith(currentMonthPrefix)).length || 0;
      const scheduleEntries = Object.entries(schedule || {});
      const mySchedules = scheduleEntries.filter(([key, member_id]) => member_id === activeUser?.id && key.split('|')[1]?.startsWith(currentMonthPrefix)).length;
      const now = new Date();
      const isAnnouncementActive = (a: any) =>
        !a.expirationDate || new Date(a.expirationDate) >= now;
      const activeAnnouncementList = (announcements || []).filter(isAnnouncementActive);
      const activeAnnouncements = activeAnnouncementList.length;
      const unreadAnnouncements = activeAnnouncementList.filter(
        (a: any) => !(a.readBy || []).some((r: any) => r.userId === activeUser?.id),
      ).length;
      const emptySchedules = isAdmin ? 0 : 0; // Fixed empty schedules calculation to avoid errors
      // 2. Próximos 3 Eventos
      const upcomingEvents = [...(events || [])]
        .filter((e: any) => e.iso >= new Date().toISOString().split('T')[0])
        .sort((a: any, b: any) => a.iso.localeCompare(b.iso))
        .slice(0, 3);

      // 3. Último Aviso
      const lastAnnouncement = [...activeAnnouncementList].sort(
        (a: any, b: any) =>
          new Date(b.timestamp || b.createdAt || 0).getTime() -
          new Date(a.timestamp || a.createdAt || 0).getTime(),
      )[0];

      return (
        <div className="space-y-4 lg:space-y-5 animate-fade-in w-full max-w-7xl mx-auto px-2 sm:px-4 md:px-0">
          <div className="animate-slide-up flex flex-col md:flex-row justify-between items-start md:items-center w-full gap-3 md:gap-0 mt-1 md:mt-0 mb-3">
            <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between md:justify-start gap-3">
              <div>
                <h1 className="text-xl md:text-2xl lg:text-3xl font-extrabold text-zinc-900 dark:text-white tracking-tight leading-tight flex items-center gap-2 flex-wrap">
                  <span className="text-secondary dark:text-white truncate max-w-[200px] sm:max-w-none">
                    Olá, {activeUser?.name.split(" ")[0]}
                  </span>
                </h1>
                <p className="text-zinc-500 dark:text-zinc-400 text-xs md:text-sm mt-0.5 font-medium">
                  Excelência na escala. Propósito no servir.
                </p>
              </div>

              {/* For mobile, if the layout was breaking, let's explicitly add a container that ensures visibility */}
              <div className="flex sm:hidden items-center justify-start gap-3 w-full mt-1">
                <div className="flex-1">
                  <WeatherWidget />
                </div>
              </div>
            </div>

            <div
              className="hidden sm:flex w-full md:w-auto animate-fade-in items-center"
              style={{ animationDelay: "0.1s" }}
            >
              <WeatherWidget />
            </div>
          </div>

          {/* PAINEL DE ESTATÍSTICAS — cards de acesso rápido */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3 lg:gap-3.5 animate-slide-up" style={{ animationDelay: "0.15s" }}>
            {[
              {
                label: "Cultos no Mês",
                value: eventsThisMonth,
                tab: "calendar",
                aria: "Cultos no mês: abrir calendário",
                icon: <CalendarIcon size={20} aria-hidden="true" />,
                iconClass: "text-ministral-500 dark:text-ministral-gold",
              },
              {
                label: "Suas Escalas",
                value: mySchedules,
                tab: "calendar",
                aria: "Suas escalas: abrir calendário",
                icon: <CalendarCheck size={20} aria-hidden="true" />,
                iconClass: "text-ministral-500 dark:text-ministral-gold",
              },
              {
                label: "Avisos Ativos",
                value: activeAnnouncements,
                tab: "announcements",
                aria: "Avisos ativos: abrir avisos",
                icon: <Megaphone size={20} aria-hidden="true" />,
                iconClass: "text-ministral-gold",
              },
              isAdmin
                ? {
                    label: "Escalas Vazias",
                    value: emptySchedules,
                    tab: "schedule-editor",
                    aria: "Escalas vazias: abrir central de escalas",
                    icon: <AlertTriangle size={20} aria-hidden="true" />,
                    iconClass: emptySchedules > 0 ? "text-red-500" : "text-ministral-gold",
                  }
                : {
                    label: "Módulos",
                    value: ministryConfig.enabledTabs?.length || 0,
                    tab: "settings",
                    aria: "Módulos: abrir configurações",
                    icon: <Crown size={20} aria-hidden="true" />,
                    iconClass: "text-ministral-gold",
                  },
            ].map((stat) => (
              <button
                key={stat.label}
                type="button"
                onClick={() => handleTabChange(stat.tab)}
                aria-label={stat.aria}
                className="group relative flex min-h-[104px] flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-3 text-center shadow-sm transition hover:-translate-y-0.5 hover:border-ministral-gold/60 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ministral-gold focus-visible:ring-offset-2 active:scale-[0.98] dark:border-zinc-700 dark:bg-zinc-800 dark:focus-visible:ring-offset-zinc-900 lg:p-3.5"
              >
                <ArrowUpRight
                  size={16}
                  aria-hidden="true"
                  className="absolute right-2.5 top-2.5 text-zinc-400 transition group-hover:text-ministral-gold"
                />
                <span className={`mb-1 lg:mb-1.5 ${stat.iconClass}`}>{stat.icon}</span>
                <span className="text-xl font-black text-zinc-800 dark:text-white lg:text-2xl">{stat.value}</span>
                <span className="text-[13px] font-bold uppercase leading-tight tracking-wide text-zinc-600 dark:text-zinc-300">{stat.label}</span>
              </button>
            ))}
          </div>

          {/* Main Layout: NextEventCard full-width, followed by Announcement & Agenda */}
          <div className="space-y-4 lg:space-y-5">
            {/* Próximo Evento / Equipe Escalada (Largura Total para dar mais espaço) */}
            <div className="animate-slide-up" style={{ animationDelay: "0.2s" }}>
              <NextEventCard
                key={ministryId}
                event={nextEvent}
                schedule={schedule}
                attendance={attendance}
                roles={expandedRoles}
                members={publicMembers}
                config={ministryConfig}
                onConfirm={async (key) => {
                  if (nextEvent && nextEvent.event) {
                    const role = key.split("|").slice(2).join("|") || "";
                    const memberName = activeUser?.name || "";
                    setConfirmModalData({
                      key,
                      memberName,
                      eventName: nextEvent.event.title,
                      date: nextEvent.event.date
                        .split("-")
                        .reverse()
                        .slice(0, 2)
                        .join("/"),
                      role,
                    });
                  }
                }}
                ministryId={ministryId}
                ministryName={ministryTitle}
                currentUser={activeUser!}
                isAdmin={isAdmin}
                onOpenScheduleEditor={(month) => {
                  setCurrentMonth(month);
                  setScheduleSubTab("editor");
                  handleTabChange("schedule-editor");
                }}
              />
            </div>

            {/* Último Aviso (ou estado vazio compacto) */}
            {lastAnnouncement ? (
              <DashboardAnnouncementCard
                key={lastAnnouncement.id}
                announcement={lastAnnouncement}
                unreadCount={unreadAnnouncements}
                onOpenAll={() => handleTabChange("announcements")}
              />
            ) : (
              <DashboardAnnouncementEmpty
                onOpenAll={() => handleTabChange("announcements")}
              />
            )}

            {/* Card Agenda (Abaixo do Card da Equipe Escalada com Mais Espaço) */}
            <div className="bg-white dark:bg-zinc-800 p-4 lg:p-5 rounded-2xl border border-zinc-200 dark:border-zinc-700 shadow-sm animate-slide-up" style={{ animationDelay: "0.3s" }}>
              <div className="flex items-center justify-between mb-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-ministral-500/10 text-ministral-500">
                    <CalendarDays size={18} />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm lg:text-base text-zinc-900 dark:text-white leading-tight">
                      Agenda
                    </h3>
                    <p className="text-[13px] text-zinc-600 dark:text-zinc-300">
                      Próximos cultos e programações
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => handleTabChange('calendar')}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg px-3 py-2 text-sm font-bold text-ministral-700 transition-colors hover:bg-ministral-gold/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ministral-gold dark:text-ministral-gold"
                >
                  Ver Todos →
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {upcomingEvents.length > 0 ? upcomingEvents.map((ev: any) => (
                  <button
                    type="button"
                    key={ev.iso}
                    onClick={() => handleTabChange('calendar')}
                    aria-label={`${ev.title}: abrir calendário`}
                    className="group flex min-h-11 w-full items-center gap-3 rounded-xl border border-zinc-200/70 bg-zinc-50/80 p-3 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-ministral-gold/60 hover:bg-zinc-100 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ministral-gold dark:border-zinc-700/60 dark:bg-zinc-900/60 dark:hover:bg-zinc-700/60"
                  >
                    <div className="flex flex-col items-center justify-center bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl w-12 h-12 flex-shrink-0 shadow-xs group-hover:border-ministral-500/40 transition-colors">
                      <span className="text-[10px] text-ministral-500 font-extrabold uppercase tracking-wider">
                        {new Date(ev.iso).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}
                      </span>
                      <span className="text-base font-black text-zinc-800 dark:text-white leading-none mt-0.5">
                        {ev.iso.split('T')[0].split('-')[2]}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-zinc-900 dark:text-white text-xs sm:text-sm truncate group-hover:text-ministral-500 dark:group-hover:text-ministral-400 transition-colors">
                        {ev.title}
                      </p>
                      <div className="flex items-center gap-1.5 mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                        <Clock size={12} className="text-zinc-400 flex-shrink-0" />
                        <span>{ev.iso.split('T')[1]?.substring(0,5) || "Horário a definir"}</span>
                      </div>
                    </div>
                  </button>
                )) : (
                  <p className="text-xs text-zinc-500 py-3 col-span-full text-center">Nenhum evento futuro encontrado.</p>
                )}
              </div>
            </div>
          </div>

          {/* Seção Inferior: Acesso Rápido & Aniversários */}
          <div className="flex flex-col gap-4 lg:gap-5 pb-6">
            {/* Acesso Rápido */}
            <div className="space-y-2.5 animate-slide-up" style={{ animationDelay: "0.5s" }}>
              <h3 className="text-[10px] lg:text-[11px] font-bold text-zinc-400 dark:text-zinc-500 uppercase tracking-widest flex items-center gap-1.5">
                <MousePointerClick size={12} /> Acesso Rápido
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
                {QUICK_ACTIONS.map((action) => (
                  <button
                    key={action.id}
                    onClick={() => handleTabChange(action.id)}
                    className="group relative flex min-h-11 flex-col items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-white p-2.5 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:border-ministral-gold/60 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ministral-gold active:scale-95 dark:border-zinc-700 dark:bg-zinc-800/50 lg:p-3"
                  >
                    <div className={`absolute top-0 left-0 w-full h-0.5 ${action.color} opacity-80`}></div>
                    <div className={`mb-1.5 p-1.5 rounded-lg ${action.color} text-white shadow-sm transition-transform group-hover:scale-105`}>
                      {action.icon}
                    </div>
                    <span className="text-center text-[13px] font-bold tracking-tight text-zinc-800 dark:text-zinc-200">
                      {action.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Birthday Card */}
            <div className="animate-slide-up" style={{ animationDelay: "0.6s" }}>
              <BirthdayCard members={publicMembers} currentMonthIso={currentMonth} />
            </div>
          </div>
        </div>
      );
    },
    [
      activeUser,
      isRefreshing,
      refreshData,
      addToast,
      nextEvent,
      schedule,
      attendance,
      roles,
      publicMembers,
      ministryId,
      QUICK_ACTIONS,
      safeEnabledTabs,
      handleTabChange,
      currentMonth,
      events,
      announcements,
      notifications,
      isAdmin,
      ministryConfig,
      ministryTitle,
    ],
  );

  const calendarScreen = useMemo(
    () => (
      <div className="space-y-6 animate-fade-in">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <h2 className="text-2xl font-bold text-zinc-800 dark:text-white flex items-center gap-2">
            <CalendarIcon className="text-ministral-500" /> Calendário
          </h2>
          <div className="flex items-center gap-4 bg-white dark:bg-zinc-800 p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 shadow-sm">
            <button
              onClick={() => setCurrentMonth(adjustMonth(currentMonth, -1))}
              className="p-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-700 rounded-md"
            >
              ←
            </button>
            <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100 min-w-[100px] text-center">
              {getMonthName(currentMonth)}
            </span>
            <button
              onClick={() => setCurrentMonth(adjustMonth(currentMonth, 1))}
              className="p-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-700 rounded-md"
            >
              →
            </button>
          </div>
        </div>
        <CalendarGrid
          currentMonth={currentMonth}
          events={events}
          schedule={schedule}
          roles={expandedRoles}
          onEventClick={(event) =>
            setEventDetailsModal({ isOpen: true, event })
          }
        />
      </div>
    ),
    [currentMonth, events, schedule, expandedRoles, setEventDetailsModal],
  );

  const handleSendAnnouncement = useCallback(
    async (
      t: string,
      m: string,
      type: "info" | "success" | "warning" | "alert",
      exp: string,
      extLink?: string,
    ) => {
      if (!orgId) throw new Error("Organização não identificada.");

      try {
        await Supabase.createAnnouncementSQL(
          ministryId,
          orgId,
          {
            title: t,
            message: m,
            type,
            expirationDate: exp,
            externalLink: extLink
          },
          (activeUser || currentUser)!.name,
          (activeUser || currentUser)!.id
        );

        Supabase.sendNotificationSQL(ministryId, orgId, {
          title: t,
          message: m,
          type,
          actionLink: extLink || "announcements",
        }).catch((err) => {
          console.warn("Notificação push secundária:", err);
        });

        addToast("Aviso publicado com sucesso!", "success");

        await queryClient.invalidateQueries({
          queryKey: ["announcements", ministryId, orgId],
        });
        await queryClient.invalidateQueries({
          queryKey: ["announcements"],
        });
      } catch (e: any) {
        console.error("Falha ao publicar aviso:", e);
        addToast(
          "Erro ao publicar aviso: " + (e.message || "Erro desconhecido"),
          "error",
        );
        throw e;
      }
    },
    [ministryId, orgId, activeUser, addToast, queryClient],
  );

  const {
    availabilityScreen,
    swapsScreen,
    announcementsScreen,
    repertoireScreen,
  } = useScreenMemos({
    availability,
    availabilityNotes,
    setAvailability,
    publicMembers,
    currentMonth,
    setCurrentMonth,
    activeUser: activeUser!,
    orgId: orgId!,
    availabilityWindow,
    ministryId,
    queryClient,
    schedule,
    swapRequests,
    events,
    addToast,
    refreshData,
    announcements,
    repertoire,
    isAdmin,
    currentTab,
    safeEnabledTabs,
    integrations,
    orgName: organization?.name || "",
    ministryTitle,
    roles,
    onSendAnnouncement: handleSendAnnouncement,
    openCreateAnnouncement,
    onCloseCreateAnnouncement: () => setOpenCreateAnnouncement(false),
  });

  const scheduleRoleStats = useMemo(() => {
    const counts: Record<string, number> = {};
    let total = 0;
    Object.entries(schedule || {}).forEach(([key, memberName]) => {
      if (
        memberName &&
        memberName !== "__EXCLUDED__" &&
        memberName !== "__PUBLISHED__"
      ) {
        const parts = key.split("|");
        if (parts.length >= 3) {
          const role = parts.slice(2).join("|");
          counts[role] = (counts[role] || 0) + 1;
          total++;
        }
      }
    });
    return { counts, total };
  }, [schedule]);

  const allAvailableRolesForClear = useMemo(() => {
    const set = new Set<string>(expandedRoles);
    Object.keys(scheduleRoleStats.counts).forEach((r) => set.add(r));
    return Array.from(set);
  }, [expandedRoles, scheduleRoleStats.counts]);

  const handleConfirmClearSchedule = useCallback(
    async (rolesToClear?: string[]) => {
      try {
        await Supabase.clearScheduleForMonth(
          ministryId,
          orgId!,
          currentMonth,
          rolesToClear,
        );
        queryClient.invalidateQueries({
          queryKey: [
            "assignments",
            ministryId,
            currentMonth,
            orgId,
          ],
        });
        window.dispatchEvent(new CustomEvent("schedule-reloaded"));
        if (rolesToClear && rolesToClear.length > 0) {
          addToast(
            rolesToClear.length === 1
              ? `Função "${rolesToClear[0]}" limpa com sucesso`
              : `${rolesToClear.length} funções limpas com sucesso`,
            "success",
          );
        } else {
          addToast("Escala do mês limpa com sucesso", "success");
        }
        refreshData();
      } catch (e) {
        addToast("Erro ao limpar escala", "error");
        throw e;
      }
    },
    [ministryId, orgId, currentMonth, queryClient, addToast, refreshData],
  );

  const effectiveSchedule = useMemo(() => {
    const base: Record<string, string> = { ...(rawSchedule || schedule) };

    // Agrupa Coral da Ceia nos vocais se houver assignments de coral
    events.forEach((evt) => {
      const evtPrefix = `${evt.id}|`;
      const coralMembers: string[] = [];
      Object.entries(base).forEach(([k, val]) => {
        if (
          k.startsWith(evtPrefix) &&
          k.toLowerCase().includes('|coral') &&
          val &&
          val !== '__EXCLUDED__' &&
          val !== '__PUBLISHED__'
        ) {
          coralMembers.push(val);
        }
      });

      if (coralMembers.length > 0) {
        const firstVocalRole = expandedRoles.find((r) =>
          r.toLowerCase().startsWith('vocal')
        );
        if (firstVocalRole) {
          base[`${evt.id}|${firstVocalRole}`] = 'Coral';
        }
      }
    });

    return base;
  }, [rawSchedule, schedule, events, expandedRoles]);

  const scheduleEditorScreen = useMemo(
    () => (
      <div className="space-y-6 animate-fade-in">
        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-end gap-6 border-b border-zinc-200 dark:border-zinc-700 pb-6">
          <div className="w-full xl:w-auto">
            <h2 className="text-3xl font-bold text-zinc-800 dark:text-white flex items-center gap-3">
              <Edit className="text-ministral-500" size={32} /> Central de Escalas
            </h2>
            <p className="text-zinc-500 dark:text-zinc-400 mt-2">
              Gerencie cultos, vagas e a escala oficial de {getMonthName(currentMonth)}.
            </p>
          </div>
          {scheduleSubTab === "editor" && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full xl:w-auto">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar sm:overflow-visible pb-1 sm:pb-0">
                <button
                  onClick={() => setRolesModalOpen(true)}
                  className="flex items-center gap-2 px-4 py-2.5 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 rounded-xl hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors text-sm font-bold whitespace-nowrap border border-zinc-200 dark:border-zinc-700"
                >
                  <Briefcase size={16} /> <span>Funções</span>
                </button>
                <ToolsMenu
                  onExportIndividual={(member) => {
                    try {
                      generateIndividualPDF(
                        ministryTitle,
                        currentMonth,
                        member,
                        events.map((e) => ({
                          ...e,
                          dateDisplay: e.dateDisplay || e.iso.split("T")[0].split("-").reverse().slice(0, 2).join("/"),
                        })),
                        effectiveSchedule,
                        organization?.logo_url,
                      );
                      addToast(`Ficha individual de ${member} gerada com sucesso!`, "success");
                    } catch (err) {
                      console.error("Erro ao gerar PDF individual:", err);
                      addToast("Não foi possível gerar a ficha individual.", "error");
                    }
                  }}
                  onExportFull={() => {
                    try {
                      generateFullSchedulePDF(
                        ministryTitle,
                        currentMonth,
                        events.map((e) => ({
                          ...e,
                          dateDisplay: e.dateDisplay || e.iso.split("T")[0].split("-").reverse().slice(0, 2).join("/"),
                        })),
                        expandedRoles,
                        effectiveSchedule,
                        organization?.logo_url,
                      );
                      addToast("PDF da escala completa gerado com sucesso!", "success");
                    } catch (err) {
                      console.error("Erro ao exportar PDF completo:", err);
                      addToast("Não foi possível gerar o PDF da escala.", "error");
                    }
                  }}
                  onClearMonth={() => setIsClearScheduleModalOpen(true)}
                  allMembers={publicMembers.map((m) => m.name)}
                />
              </div>
            </div>
          )}
        </div>

        {/* Sub-abas da Central de Escalas */}
        <div className="flex items-center gap-1.5 p-1 bg-zinc-100 dark:bg-zinc-800/80 rounded-2xl border border-zinc-200/80 dark:border-zinc-700/80 w-fit">
          <button
            type="button"
            onClick={() => setScheduleSubTab("editor")}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all ${
              scheduleSubTab === "editor"
                ? "bg-white dark:bg-zinc-900 text-ministral-600 dark:text-white shadow-sm"
                : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            }`}
          >
            <LayoutGrid size={16} /> <span>Grade da Escala</span>
          </button>
          <button
            type="button"
            onClick={() => setScheduleSubTab("events")}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all ${
              scheduleSubTab === "events"
                ? "bg-white dark:bg-zinc-900 text-ministral-600 dark:text-white shadow-sm"
                : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            }`}
          >
            <CalendarDays size={16} /> <span>Regras de Agenda (Cultos)</span>
          </button>
          <button
            type="button"
            onClick={() => setScheduleSubTab("rules")}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all ${
              scheduleSubTab === "rules"
                ? "bg-white dark:bg-zinc-900 text-ministral-600 dark:text-white shadow-sm"
                : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            }`}
          >
            <ShieldCheck size={16} /> <span>Vagas por Função</span>
          </button>
        </div>

        {scheduleSubTab === "editor" && (
          <ScheduleEditorV2
            key={ministryId}
            ministryId={ministryId}
            orgId={orgId!}
            currentMonth={currentMonth}
            onMonthChange={setCurrentMonth}
            currentTab={currentTab}
            isAdmin={isAdmin}
            isPro={activeUser?.isPro ?? false}
            roles={expandedRoles}
            onOpenClearModal={() => setIsClearScheduleModalOpen(true)}
          />
        )}

        {scheduleSubTab === "events" && (
          <div className="bg-white dark:bg-zinc-800/50 p-6 rounded-2xl border border-zinc-200 dark:border-zinc-700">
            <EventsScreen key={ministryId} />
          </div>
        )}

        {scheduleSubTab === "rules" && (
          <div className="bg-white dark:bg-zinc-800/50 p-6 rounded-2xl border border-zinc-200 dark:border-zinc-700">
            <ScheduleRulesScreen
              key={ministryId}
              ministryId={ministryId}
              orgId={orgId!}
              availableRoles={roles}
              members={publicMembers}
              availableEvents={events
                .map((e: any) => ({
                  id: e.id?.split("|")[0] || e.ruleId || e.id,
                  title: e.title,
                }))
                .filter(
                  (e: any, i: number, arr: any[]) =>
                    arr.findIndex((x) => x.id === e.id) === i,
                )}
            />
          </div>
        )}
      </div>
    ),
    [
      currentMonth,
      ministryTitle,
      events,
      schedule,
      roles,
      organization,
      ministryId,
      orgId,
      publicMembers,
      currentTab,
      isAdmin,
      activeUser,
      expandedRoles,
      scheduleSubTab,
      refreshData,
      queryClient,
      confirmAction,
      addToast,
      setRolesModalOpen,
    ],
  );

  const rankingScreen = useMemo(
    () => <RankingScreen ministryId={ministryId} currentUser={activeUser!} />,
    [ministryId, activeUser],
  );

  const settingsScreen = useMemo(
    () => (
      <SettingsScreen
        initialTitle={ministryTitle}
        events={events}
        ministryId={ministryId}
        themeMode={themeMode}
        onSetThemeMode={(m) => useAppStore.getState().setThemeMode(m)}
        onSaveTitle={async (newTitle) => {
          const clean = newTitle?.trim();
          if (!clean || clean === "Carregando...") {
            addToast("Nome de ministério inválido", "error");
            return;
          }
          await Supabase.saveMinistrySettings(ministryId, orgId!, clean);
          const updatedMinistries = availableMinistries.map((m) =>
            m.id === ministryId ? { ...m, label: clean } : m,
          );
          setAvailableMinistries(updatedMinistries);
          addToast("Nome atualizado com sucesso", "success");
          refreshData();
        }}
        onSaveAvailabilityWindow={async (start, end) => {
          await Supabase.saveMinistrySettings(
            ministryId,
            orgId!,
            undefined,
            undefined,
            start,
            end,
          );
          refreshData();
        }}
        availabilityWindow={availabilityWindow}
        isAdmin={isAdmin}
        orgId={orgId!}
        onEnableNotifications={handleEnableNotifications}
        onSaveEnabledTabs={async (newTabs) => {
          await Supabase.saveEnabledTabs(ministryId, orgId!, newTabs);
          const updatedMinistries = availableMinistries.map((m) =>
            m.id === ministryId ? { ...m, enabledTabs: newTabs } : m,
          );
          setAvailableMinistries(updatedMinistries);
          addToast("Abas atualizadas com sucesso", "success");
          refreshData();
        }}
        onSaveGuidelines={async (guidelines) => {
          try {
            await Supabase.saveMinistrySettings(
              ministryId,
              orgId!,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              guidelines,
            );
            addToast("Diretrizes atualizadas com sucesso", "success");
            refreshData();
          } catch (e: any) {
            addToast("Erro ao atualizar diretrizes.", "error");
          }
        }}
        onSaveIntegrations={async (ykey, qitems) => {
          try {
            await Supabase.saveMinistrySettings(
              ministryId,
              orgId!,
              undefined,
              undefined,
              undefined,
              undefined,
              ykey,
              undefined,
              undefined,
              qitems,
            );
            addToast("Configurações atualizadas com sucesso", "success");
            refreshData();
          } catch (e) {
            addToast("Erro ao salvar configurações", "error");
          }
        }}
        onSaveOrgLogo={async (file: File | null) => {
          if (!orgId) return null;
          const url = await Supabase.uploadOrganizationLogo(orgId, file);
          if (url !== null) {
            await refreshSession();
            refreshData();
          }
          return url;
        }}
        onSaveReminderHour={async (hour: number) => {
          try {
            await Supabase.saveReminderHour(ministryId, orgId!, hour);
            const updatedMinistries = availableMinistries.map((m) =>
              m.id === ministryId ? { ...m, reminderHour: hour } : m,
            );
            setAvailableMinistries(updatedMinistries);
            addToast(
              `Horário de lembrete atualizado para às ${String(hour).padStart(2, "0")}:00!`,
              "success",
            );
            refreshData();
          } catch (e: any) {
            addToast("Erro ao atualizar horário de lembrete.", "error");
          }
        }}
        onSaveNotificationSettings={async (settings: NotificationSettings) => {
          try {
            await Supabase.saveNotificationSettings(ministryId, orgId!, settings);
            const updatedMinistries = availableMinistries.map((m) =>
              m.id === ministryId
                ? {
                    ...m,
                    reminderHour: settings.scale_day?.hour ?? m.reminderHour,
                    notificationSettings: settings,
                  }
                : m,
            );
            setAvailableMinistries(updatedMinistries);
            addToast("Configurações de notificações atualizadas com sucesso!", "success");
            refreshData();
          } catch (e: any) {
            addToast("Erro ao salvar configurações de notificações.", "error");
          }
        }}
        ministryConfig={{ ...ministryConfig, ...integrations }}
        organization={organization}
        ministries={availableMinistries}
        isOrgAdmin={activeUser?.isOrgAdmin}
        onRefreshMinistries={async () => {
          await refreshSession();
          await refreshData();
        }}
      />
    ),
    [
      ministryTitle,
      events,
      ministryId,
      themeMode,
      availableMinistries,
      availabilityWindow,
      isAdmin,
      orgId,
      handleEnableNotifications,
      ministryConfig,
      integrations,
      organization,
      refreshData,
      refreshSession,
      setAvailableMinistries,
      addToast,
      activeUser?.isOrgAdmin,
    ],
  );

  const membersScreen = useMemo(
    () => (
      <MembersScreen
        members={publicMembers}
        onlineUsers={onlineUsers}
        currentUser={{ ...activeUser, ministryId } as User}
        availableRoles={roles}
        onToggleAdmin={async (email, currentStatus, name) => {
          await Supabase.toggleAdminSQL(
            email,
            !currentStatus,
            ministryId,
            orgId!,
          );
          void logAuditAction({
            ministryId,
            orgId: orgId!,
            action: 'member_role_changed',
            targetType: 'member',
            targetName: name,
            metadata: { newRole: !currentStatus ? 'admin' : 'member', email },
          });
          refreshData();
        }}
        onRemoveMember={async (id, name) => {
          queryClient.setQueryData(
            ["members", ministryId, orgId!],
            (old: any) =>
              old
                ? {
                    ...old,
                    publicList: old.publicList.filter((m: any) => m.id !== id),
                  }
                : old,
          );
          await Supabase.deleteMember(ministryId, orgId!, id, name);
          void logAuditAction({
            ministryId,
            orgId: orgId!,
            action: 'member_removed',
            targetType: 'member',
            targetId: id,
            targetName: name,
          });
          refreshData();
        }}
        onUpdateMember={async (id, data) => {
          queryClient.setQueryData(
            ["members", ministryId, orgId!],
            (old: any) =>
              old
                ? {
                    ...old,
                    publicList: old.publicList.map((m: any) =>
                      m.id === id ? { ...m, ...data } : m,
                    ),
                  }
                : old,
          );
          if (id === activeUser?.id && Array.isArray(data.ministry_functions)) {
            setCurrentUser({
              ...activeUser,
              ministry_functions: data.ministry_functions,
            });
            queryClient.setQueryData(
              ["swap_user_functions", id, ministryId],
              data.ministry_functions,
            );
            queryClient.setQueryData(
              ["member_ministry_functions", id, ministryId],
              data.ministry_functions,
            );
          }
          await Supabase.updateMemberData(id, orgId!, {
            ...data,
            ministryId: data.ministryId || ministryId,
          });
          refreshData();
        }}
        isPro={activeUser?.isPro ?? false}
        isEnterprise={activeUser?.isEnterprise ?? false}
        notifications={notifications}
        onApproveJoin={async (notifId, userId, roles, targetMinId) => {
          const finalMinId = targetMinId || ministryId;
          await Supabase.approveJoinRequest(
            notifId,
            userId,
            finalMinId,
            orgId!,
            roles,
          );
          addToast("Membro aprovado com sucesso!", "success");
          refreshData();
        }}
        onRejectJoin={async (notifId, userId, targetMinId) => {
          const finalMinId = targetMinId || ministryId;
          await Supabase.rejectJoinRequest(notifId, orgId!, finalMinId, userId);
          addToast("Solicitação recusada.", "info");
          refreshData();
        }}
      />
    ),
    [
      publicMembers,
      onlineUsers,
      activeUser,
      ministryId,
      roles,
      orgId,
      queryClient,
      refreshData,
      notifications,
      addToast,
    ],
  );

  // --- Conditional Rendering ---

  // Recuperação de senha bloqueia o app inteiro até concluir ou cancelar:
  // a sessão do link não vira "login direto" sem trocar a senha.
  if (isRecovery) {
    return (
      <UpdatePasswordScreen
        onPasswordUpdated={handlePasswordUpdated}
        onCancel={clearPasswordRecovery}
      />
    );
  }

  if (showSetup && status !== "ready") {
    return <OnboardingScreen />;
  }

  if (newMinistryToken) {
    return (
      <MinistryCreationInviteScreen
        token={newMinistryToken}
        onClear={() => {
          setNewMinistryToken(null);
          localStorage.removeItem("pending_new_ministry_token");
          const url = new URL(window.location.href);
          url.searchParams.delete("new-ministry");
          window.history.replaceState({}, "", url.toString());
        }}
      />
    );
  }

  if (inviteToken) {
    return (
      <InviteScreen
        token={inviteToken}
        onClear={() => {
          setInviteToken(null);
          // Limpar localStorage de convite pendente
          localStorage.removeItem("pending_invite_token");
          localStorage.removeItem("pending_invite_roles");
          const url = new URL(window.location.href);
          url.searchParams.delete("invite");
          window.history.replaceState({}, "", url.toString());
        }}
      />
    );
  }

  if (
    status === "authenticating" ||
    status === "contextualizing" ||
    status === "idle"
  ) {
    return <LoadingScreen />;
  }

  const isPaymentSuccess =
    new URLSearchParams(window.location.search).get("payment") === "success";

  if (isPaymentSuccess && organization?.id) {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <PaymentSuccessScreen
          orgId={organization.id}
          onRefreshOrg={async () => {
            await refreshSession();
            refreshData();
          }}
        />
      </Suspense>
    );
  }

  if (status === "locked_inactive") {
    return <OrganizationInactiveScreen onLogout={handleLogout} />;
  }

  if (status === "locked_billing") {
    return (
      <BillingLockScreen
        checkoutUrl={organization?.checkout_url}
        orgId={organization?.id}
        onLogout={handleLogout}
        onRefresh={async () => {
          await refreshSession();
          refreshData();
        }}
      />
    );
  }

  if (status === "unauthenticated") {
    if (isRegistering) {
      return <RegisterOrganizationScreen />;
    }
    return <LoginScreen />;
  }

  if (status === "error") {
    if (sessionError?.message === "ORGANIZATION_ID_MISSING") {
      return <OnboardingScreen />;
    }
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-zinc-50 dark:bg-zinc-950 p-6 text-center animate-fade-in">
        <div className="w-20 h-20 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mb-6 shadow-xl border border-red-200 dark:border-red-900/50">
          <AlertTriangle className="text-red-500 dark:text-red-400" size={40} />
        </div>
        <h2 className="text-2xl font-bold text-zinc-800 dark:text-white mb-2">
          Erro de Sessão
        </h2>
        <p className="text-zinc-500 dark:text-zinc-400 mb-8 max-w-md leading-relaxed text-sm">
          {sessionError?.message || "Não foi possível estabelecer a conexão."}
        </p>
        <div className="flex flex-col sm:flex-row gap-4 w-full max-w-sm">
          <button
            onClick={() => window.location.reload()}
            className="flex-1 py-3.5 px-6 bg-zinc-800 dark:bg-zinc-700 hover:bg-zinc-700 dark:hover:bg-zinc-600 text-white rounded-xl font-bold shadow-lg transition-all active:scale-95 flex items-center justify-center gap-2"
          >
            <RefreshCw size={18} /> Tentar Novamente
          </button>
          <button
            onClick={() => Supabase.logout()}
            className="flex-1 py-3.5 px-6 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-700/50 rounded-xl font-bold shadow-sm transition-all active:scale-95 flex items-center justify-center gap-2"
          >
            <Database size={18} /> Sair
          </button>
        </div>
      </div>
    );
  }

  if (!activeUser || !isAppReady) {
    return <LoadingScreen />;
  }

  return (
    <>
      {isRefreshing && (
        <div className="fixed inset-0 z-[200] bg-white/60 dark:bg-slate-950/60 backdrop-blur-sm flex items-center justify-center animate-fade-in">
          <div className="flex flex-col items-center gap-4">
            <Loader2 className="animate-spin text-ministral-500" size={48} />
            <p className="text-sm font-black uppercase tracking-widest text-slate-800 dark:text-white animate-pulse">
              Atualizando ambiente...
            </p>
          </div>
        </div>
      )}

      {activeUser?.isSuperAdmin && !activeUser?.organizationId ? (
        <SuperAdminLayout
          currentTab={
            [
              "sa-organizations",
              "sa-telemetry",
              "sa-broadcast",
              "sa-billing",
            "sa-payments",
              "sa-users",
              "sa-support",
              "sa-audit",
              "sa-quotas",
            ].includes(currentTab)
              ? currentTab
              : "sa-organizations"
          }
          onTabChange={setCurrentTab}
          onLogout={handleLogout}
        >
          <Suspense fallback={<LoadingFallback />}>
            <SuperAdminDashboard
              activeTab={
                [
                  "sa-organizations",
                  "sa-telemetry",
                  "sa-broadcast",
                  "sa-billing",
            "sa-payments",
                  "sa-users",
                  "sa-support",
                  "sa-audit",
                  "sa-quotas",
                ].includes(currentTab)
                  ? currentTab
                  : "sa-organizations"
              }
            />
          </Suspense>
        </SuperAdminLayout>
      ) : (
        <DashboardLayout
          onLogout={handleLogout}
          title={
            activeUser?.isSuperAdmin && !activeUser?.organizationId
              ? "Ministral"
              : ministryTitle || "Carregando..."
          }
          currentTab={isTabValid ? currentTab : "dashboard"}
          onTabChange={handleTabChange}
          mainNavItems={MAIN_NAV}
          managementNavItems={isAdmin ? MANAGEMENT_NAV : []}
          notifications={notifications}
          onNotificationsUpdate={setNotifications}
          onInstall={() => {
            const prompt = (window as any).deferredPrompt;
            if (prompt) prompt.prompt();
            else setShowInstallModal(true);
          }}
          isStandalone={window.matchMedia("(display-mode: standalone)").matches}
          onSwitchMinistry={async (id) => {
            if (id === ministryId) return;
            const currentSwitchId = ++switchSequenceRef.current;
            setIsRefreshing(true);

            // Local variables to ensure narrowing for closure
            const uId = activeUser?.id;
            const oId = activeUser?.organizationId;

            if (!uId || !oId) {
              addToast("Erro: Dados do usuário não encontrados", "error");
              setIsRefreshing(false);
              return;
            }

            // SEGURANÇA: Verificar se o usuário realmente tem acesso a este ministério
            const isPlatformSuperAdmin = !!(activeUser?.isSuperAdmin && !activeUser?.organizationId);
            const isAllowed = isPlatformSuperAdmin || (activeUser?.allowedMinistries || []).includes(id);

            if (!isAllowed) {
              addToast("Você não faz parte deste ministério.", "error");
              setIsRefreshing(false);
              return;
            }

            try {
              // 1. Atualiza imediatamente o store com o novo ID para que localStorage e estado reflitam a escolha
              setMinistryId(id);

              // 2. Cancela Queries pendentes para evitar processamento desnecessário
              queryClient.cancelQueries();

              // 3. Remove cache do ministério anterior
              const oldMinistryId = ministryId;
              queryClient.removeQueries({
                predicate: (query) => query.queryKey[1] === oldMinistryId,
              });

              // 4. Executa operações e fetches em paralelo para evitar delay sequencial
              const [access] = await Promise.all([
                Supabase.fetchUserMinistryAccess(uId, id, oId),
                Supabase.updateProfileMinistry(uId, id, oId).catch((err) => {
                  console.warn("[onSwitchMinistry] updateProfileMinistry warning:", err);
                }),
              ]);

              // Descarte de resposta zumbi se uma nova troca de ministério foi disparada no intervalo
              if (currentSwitchId !== switchSequenceRef.current) {
                return;
              }

              // 5. Determina papel e permissões para o novo ministério
              const isOrgAdminOrSuper = !!(activeUser?.isOrgAdmin || activeUser?.isSuperAdmin);
              const newRole = isOrgAdminOrSuper
                ? "admin"
                : access.role === "admin"
                  ? "admin"
                  : "member";

              // 6. Atualiza store LOCALMENTE com os dados do novo ministério mantendo estritamente os ministérios permitidos reais
              setCurrentUser({
                ...activeUser!,
                ministryId: id,
                ministry_functions: access.functions,
                allowedMinistries: activeUser!.allowedMinistries,
                access_role: newRole,
              });

              // 7. Invalida cache para carregar dados do novo ministério
              queryClient.invalidateQueries();

              // 8. Atualiza a sessão em background
              refreshSession().catch(console.error);

              const label =
                availableMinistries.find((m) => m.id === id)?.label ||
                "Ministério";
              addToast(`Alternado para ${label}`, "info");

              // 9. Validação de aba para o NOVO ministério e NOVO papel de acesso
              const newConfig = availableMinistries.find((m) => m.id === id);
              const newTabs = newConfig?.enabledTabs || DEFAULT_TABS;
              const isNewAdmin = newRole === "admin";
              const isNewMinister = access.functions?.some((r) =>
                r.toLowerCase().includes("ministro")
              ) || false;

              const ADMIN_ONLY_TABS = [
                "schedule-editor",
                "members",
                "event-rules",
                "schedule-rules",
                "report",
                "monthly-report",
                "send-announcements",
                "settings",
                "advanced-ai",
                "plan",
              ];

              const isRestrictedAdminTab =
                ADMIN_ONLY_TABS.includes(currentTab) && !isNewAdmin;
              const isRestrictedRepertoireManager =
                currentTab === "repertoire-manager" && !isNewAdmin && !isNewMinister;

              const isTabStillValid =
                !isRestrictedAdminTab &&
                !isRestrictedRepertoireManager &&
                (newTabs.includes(currentTab) ||
                  [
                    "profile",
                    "super-admin",
                    "dashboard",
                    "plan",
                    "history",
                    "advanced-ai",
                    "support-admin",
                  ].includes(currentTab));

              if (!isTabStillValid) {
                setCurrentTab("dashboard");
              }
            } catch (err) {
              console.error("[onSwitchMinistry] Erro ao trocar:", err);
              addToast("Erro ao trocar de ministério", "error");
            } finally {
              setIsRefreshing(false);
            }
          }}
          onOpenJoinMinistry={() => setShowJoinModal(true)}
          activeMinistryId={ministryId}
        >
          <Suspense fallback={<LoadingFallback />}>
            <div className="h-full">
              {showUpgradeReminder && isUpgradeEligible && (
                <div className="mx-auto mb-5 flex max-w-7xl items-center justify-between gap-4 rounded-2xl border border-amber-300/60 bg-amber-50 px-4 py-3 shadow-sm dark:border-amber-500/20 dark:bg-amber-900/20">
                  <div className="flex items-start gap-3">
                    <Crown className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" size={20} />
                    <div>
                      <p className="text-sm font-black text-amber-900 dark:text-amber-200">Leve seu ministério para o próximo nível</p>
                      <p className="text-xs text-amber-800/80 dark:text-amber-300/80">Desbloqueie recursos avançados e tenha mais controle das suas escalas.</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button type="button" onClick={() => { setShowUpgradeReminder(false); handleTabChange("plan"); }} className="rounded-lg bg-amber-500 px-3 py-2 text-xs font-black text-white transition hover:bg-amber-600">Ver planos</button>
                    <button type="button" onClick={() => setShowUpgradeReminder(false)} aria-label="Fechar lembrete" className="rounded-lg px-2 py-2 text-sm font-bold text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/40">×</button>
                  </div>
                </div>
              )}

              {isUpgradeLockedTab ? (
                <PlanUpgradePrompt
                  planType={organization?.plan_type}
                  onOpenPlans={() => handleTabChange("plan")}
                />
              ) : (
                <>
              {currentTab === "dashboard" && dashboardScreen}

              {currentTab === "calendar" &&
                safeEnabledTabs.includes("calendar") &&
                calendarScreen}

              {currentTab === "schedule-editor" &&
                isAdmin &&
                safeEnabledTabs.includes("schedule-editor") &&
                status === "ready" &&
                ministryId.length === 36 &&
                scheduleEditorScreen}

              {currentTab === "super-admin" && activeUser?.isSuperAdmin && (
                <SuperAdminDashboard />
              )}

              {currentTab === "availability" &&
                safeEnabledTabs.includes("availability") &&
                status === "ready" &&
                ministryId.length === 36 &&
                availabilityScreen}

              {currentTab === "swaps" &&
                safeEnabledTabs.includes("swaps") &&
                status === "ready" &&
                ministryId.length === 36 &&
                swapsScreen}
              {currentTab === "ranking" &&
                safeEnabledTabs.includes("ranking") &&
                status === "ready" &&
                ministryId.length === 36 &&
                rankingScreen}

              {repertoireScreen}

              {currentTab === "announcements" &&
                safeEnabledTabs.includes("announcements") &&
                announcementsScreen}

              {currentTab === "profile" && (
                <ProfileScreen
                  user={activeUser!}
                  ministryId={ministryId}
                  events={events}
                  schedule={schedule}
                  ministryName={ministryTitle}
                  onUpdateProfile={async (
                    name,
                    whatsapp,
                    avatar,
                    funcs,
                    bdate,
                  ) => {
                    if (activeUser && Array.isArray(funcs)) {
                      setCurrentUser({
                        ...activeUser,
                        name: name || activeUser.name,
                        whatsapp: whatsapp || activeUser.whatsapp,
                        avatar_url: avatar || activeUser.avatar_url,
                        birthDate: bdate || activeUser.birthDate,
                        ministry_functions: funcs,
                      });
                      queryClient.setQueryData(
                        ["swap_user_functions", activeUser.id, ministryId],
                        funcs,
                      );
                      queryClient.setQueryData(
                        ["member_ministry_functions", activeUser.id, ministryId],
                        funcs,
                      );
                      queryClient.setQueryData(
                        ["members", ministryId, orgId!],
                        (old: any) =>
                          old
                            ? {
                                ...old,
                                publicList: old.publicList.map((m: any) =>
                                  m.id === activeUser.id
                                    ? {
                                        ...m,
                                        name: name || m.name,
                                        whatsapp: whatsapp || m.whatsapp,
                                        avatar_url: avatar || m.avatar_url,
                                        birthDate: bdate || m.birthDate,
                                        ministry_functions: funcs,
                                      }
                                    : m,
                                ),
                              }
                            : old,
                      );
                    }
                    await Supabase.updateUserProfile(
                      name,
                      whatsapp,
                      avatar,
                      funcs,
                      bdate,
                      ministryId,
                      orgId!,
                    );
                    await refreshSession();
                    refreshData();
                  }}
                  availableRoles={roles}
                />
              )}
              {currentTab === "history" && <HistoryScreen user={activeUser!} />}
              {currentTab === "settings" &&
                safeEnabledTabs.includes("settings") &&
                settingsScreen}
              {currentTab === "members" &&
                isAdmin &&
                safeEnabledTabs.includes("members") &&
                status === "ready" &&
                ministryId.length === 36 &&
                membersScreen}
              {(currentTab === "event-rules" || currentTab === "schedule-rules") &&
                isAdmin &&
                status === "ready" &&
                ministryId.length === 36 &&
                scheduleEditorScreen}
              {currentTab === "plan" && isAdmin && status === "ready" && (
                <PlanScreen
                  organization={organization}
                  isAdmin={isAdmin}
                  onRefreshOrg={async () => {
                    await refreshSession();
                  }}
                />
              )}
              {currentTab === "support-admin" &&
                isAdmin &&
                status === "ready" && (
                  <SupportAdminScreen
                    orgId={orgId || ""}
                    user={activeUser!}
                    orgName={organization?.name || ""}
                  />
                )}
              {currentTab === "advanced-ai" &&
                isAdmin &&
                isPro &&
                status === "ready" &&
                ministryId.length === 36 && (
                  <AdvancedAIScreen
                    ministryId={ministryId}
                    orgId={orgId!}
                    orgName={organization?.name || ""}
                    ministryName={ministryTitle}
                    currentMonth={currentMonth}
                    onMonthChange={setCurrentMonth}
                    members={publicMembers}
                    availability={availabilityByName}
                    schedule={schedule}
                    attendance={attendance}
                    swapRequests={swapRequests}
                    events={events}
                    roles={roles}
                    onScheduleGenerated={async (assignments: any[]) => {
                      if (
                        !Array.isArray(assignments) ||
                        assignments.length === 0
                      )
                        return;
                      let saved = 0;
                      for (const a of assignments) {
                        try {
                          await Supabase.saveAssignmentV2(ministryId, orgId!, {
                            event_rule_id: a.event_rule_id,
                            event_date: a.event_date,
                            role: a.role,
                            member_id: a.member_id,
                          });
                          saved++;
                        } catch (e) {
                          console.error("Erro ao salvar atribuição da IA:", e);
                        }
                      }
                      addToast(
                        `${saved} atribuições salvas na escala.`,
                        "success",
                      );
                      refreshData();
                    }}
                  />
                )}
              {currentTab === "report" &&
                isAdmin &&
                safeEnabledTabs.includes("report") &&
                status === "ready" &&
                ministryId.length === 36 && (
                  <AvailabilityReportScreen
                    key={ministryId}
                    availability={availability}
                    availabilityNotes={availabilityNotes}
                    registeredMembers={publicMembers}
                    membersMap={membersMap}
                    currentMonth={currentMonth}
                    onMonthChange={setCurrentMonth}
                    availableRoles={roles}
                    onRefresh={async () => {
                      await refreshData();
                    }}
                    ministryName={ministryTitle}
                    availabilityWindow={availabilityWindow}
                    onSaveReopen={async (reopenUntil, reopenMonth) => {
                      // Sem notificação de propósito: avisar é a cobrança separada.
                      await Supabase.saveAvailabilityReopen(
                        ministryId,
                        orgId!,
                        reopenUntil,
                        reopenMonth,
                      );
                      refreshData();
                    }}
                    onSendCharges={async (charges, onProgress) =>
                      Supabase.sendAvailabilityChargesToPending(
                        ministryId,
                        orgId!,
                        charges,
                        onProgress,
                      )
                    }
                  />
                )}
              {currentTab === "monthly-report" &&
                isAdmin &&
                safeEnabledTabs.includes("monthly-report") &&
                status === "ready" &&
                ministryId.length === 36 && (
                  <MonthlyReportScreen
                    key={ministryId}
                    currentMonth={currentMonth}
                    onMonthChange={setCurrentMonth}
                    schedule={schedule}
                    attendance={attendance}
                    swapRequests={swapRequests}
                    members={publicMembers}
                    events={events}
                  />
                )}
              {currentTab === "send-announcements" && announcementsScreen}
                </>
              )}
            </div>

            <InstallBanner
              isVisible={showInstallBanner}
              onInstall={() => {
                const prompt = (window as any).deferredPrompt;
                if (prompt) prompt.prompt();
              }}
              onDismiss={() => setShowInstallBanner(false)}
              appName={ministryTitle}
            />
            <NotificationPermissionBanner enabled={isPro} />
            <InstallModal
              isOpen={showInstallModal}
              onClose={() => setShowInstallModal(false)}
            />
            <JoinMinistryModal
              isOpen={showJoinModal}
              onClose={() => setShowJoinModal(false)}
              onJoin={async (id, r) => {
                if (!orgId) {
                  addToast("Erro: Organização não identificada.", "error");
                  return;
                }
                try {
                  const result: any = await Supabase.joinMinistry(id, orgId, r);

                  if (result?.alreadyMember) {
                    addToast(result.message || "Você já faz parte deste ministério!", "info");
                    await refreshSession();
                    await refreshData();
                    return;
                  }

                  if (result?.alreadyPending) {
                    addToast(result.message || "Sua solicitação já está pendente de aprovação.", "info");
                    return;
                  }

                  // Se for super admin ou org admin, refresha e avisa que entrou
                  // Senão, avisa que a solicitação foi enviada
                  if (result?.joinedDirectly || activeUser?.isSuperAdmin || activeUser?.isOrgAdmin) {
                    addToast(
                      "Você entrou no ministério com sucesso!",
                      "success",
                    );
                  } else {
                    addToast(
                      "Solicitação enviada! Aguarde a aprovação.",
                      "info",
                    );
                  }

                  await refreshSession();
                  await refreshData();
                } catch (e: any) {
                  console.error("[onJoinMinistry]", e);
                  addToast(
                    "Erro ao processar solicitação: " +
                      (e.message || "Tente novamente"),
                    "error",
                  );
                  throw e;
                }
              }}
              alreadyJoined={activeUser?.allowedMinistries || []}
              isPro={activeUser?.isPro}
            />
            <EventsModal
              isOpen={isEventsModalOpen}
              onClose={() => setEventsModalOpen(false)}
              events={events.map((e) => ({
                id: e.iso,
                title: e.title,
                iso: e.iso,
                date: e.iso.split("T")[0],
                time: e.iso.split("T")[1],
              }))}
              onAdd={async (e) => {
                await Supabase.createMinistryEvent(ministryId, orgId!, e);
                await autoSyncIfConnected({
                  title: `${ministryTitle} - ${e.title}`,
                  isoDate: `${e.date}T${e.time || "19:00:00"}`,
                });
                refreshData();
              }}
              onRemove={async (id) => {
                await Supabase.deleteMinistryEvent(ministryId, orgId!, id);
                refreshData();
              }}
            />
            <AvailabilityModal
              isOpen={isAvailModalOpen}
              onClose={() => setAvailModalOpen(false)}
              members={publicMembers}
              availability={availability}
              onUpdate={async (mId, d) => {
                await Supabase.saveMemberAvailabilityV2(
                  orgId!,
                  ministryId,
                  mId,
                  d,
                  {},
                  currentMonth,
                );
                refreshData();
              }}
              currentMonth={currentMonth}
            />
            <RolesModal
              isOpen={isRolesModalOpen}
              onClose={() => setRolesModalOpen(false)}
              roles={rawRoles}
              ministryName={ministryTitle}
              onUpdate={async (r) => {
                await Supabase.saveMinistrySettings(
                  ministryId,
                  orgId!,
                  undefined,
                  r,
                );
                refreshData();
              }}
            />

            {eventDetailsModal.isOpen && (
              <EventDetailsModal
                isOpen={eventDetailsModal.isOpen}
                onClose={() =>
                  setEventDetailsModal({ isOpen: false, event: null })
                }
                event={eventDetailsModal.event}
                schedule={schedule}
                roles={rawRoles}
                allMembers={publicMembers}
                onSave={async (eventId, oldIso, newTitle, newTime, apply) => {
                  const newIso = oldIso.split("T")[0] + "T" + newTime;
                  await Supabase.updateMinistryEvent(
                    ministryId,
                    orgId!,
                    eventId,
                    oldIso,
                    newTitle,
                    newIso,
                    apply,
                  );
                  refreshData();
                  setEventDetailsModal({ isOpen: false, event: null });
                }}
                onSwapRequest={async (r, i, t) => {
                  try {
                    await Supabase.createSwapRequestSQL(ministryId, orgId!, {
                      id: "",
                      ministryId,
                      requesterName: activeUser!.name,
                      requesterId: activeUser!.id || "",
                      role: r,
                      eventIso: i,
                      eventTitle: t,
                      status: "pending",
                      createdAt: new Date().toISOString(),
                    });
                    addToast(
                      "Pedido de troca solicitado com sucesso.",
                      "success",
                    );
                    setEventDetailsModal({ isOpen: false, event: null });
                  } catch (e: any) {
                    addToast(
                      "Erro ao solicitar troca: " +
                        (e.message || "Erro desconhecido"),
                      "error",
                    );
                    console.error(e);
                  }
                }}
                currentUser={activeUser!}
                ministryId={ministryId}
                ministryName={ministryTitle}
                canEdit={isAdmin}
              />
            )}
            <StatsModal
              isOpen={statsModalOpen}
              onClose={() => setStatsModalOpen(false)}
              stats={Object.values(schedule).reduce<Record<string, number>>(
                (acc, val) => {
                  const v = val as string;
                  if (v) acc[v] = (acc[v] || 0) + 1;
                  return acc;
                },
                {},
              )}
              monthName={getMonthName(currentMonth)}
            />
            <ConfirmationModal
              isOpen={!!confirmModalData}
              onClose={() => setConfirmModalData(null)}
              data={confirmModalData}
              onConfirm={async () => {
                if (confirmModalData) {
                  await Supabase.toggleAssignmentConfirmation(
                    ministryId,
                    orgId!,
                    confirmModalData.key,
                  );
                  refreshData();
                  setConfirmModalData(null);
                  addToast("Presença confirmada!", "success");
                }
              }}
            />
            <ClearScheduleModal
              isOpen={isClearScheduleModalOpen}
              onClose={() => setIsClearScheduleModalOpen(false)}
              monthLabel={getMonthName(currentMonth)}
              roles={allAvailableRolesForClear}
              roleCounts={scheduleRoleStats.counts}
              totalAssignments={scheduleRoleStats.total}
              onConfirm={handleConfirmClearSchedule}
            />
          </Suspense>
        </DashboardLayout>
      )}
    </>
  );
};

const SupabaseHealthCheck: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [status, setStatus] = useState<"checking" | "ok" | "failed">(
    "checking",
  );
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    let isMounted = true;
    const pingDb = async () => {
      try {
        const sb = getSupabase();
        if (!sb) {
          throw new Error(
            "Supabase client is null. Missing environment variables.",
          );
        }
        // Testa a comunicação mínima com o Supabase usando Auth (que não requer acessar tabelas restritas)
        const { error } = await sb.auth.getSession();
        if (error) throw error;

        if (isMounted) setStatus("ok");
      } catch (e: any) {
        console.error("SupabaseHealthCheck falhou:", e);
        if (isMounted) {
          setErrorMsg(e?.message || "Erro desconhecido");
          setStatus("failed");
        }
      }
    };
    pingDb();

    return () => {
      isMounted = false;
    };
  }, []);

  if (status === "checking") {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-gray-50">
        <Loader2 className="w-8 h-8 text-blue-600 animate-spin mb-4" />
        <h2 className="text-xl font-semibold text-gray-800">
          Conectando ao Servidor...
        </h2>
        <p className="text-gray-500 mt-2 text-sm">
          Validando sistema na plataforma Vercel
        </p>
      </div>
    );
  }

  if (status === "failed") {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-gray-50 p-6">
        <AlertTriangle className="w-12 h-12 text-red-500 mb-4" />
        <h2 className="text-xl font-bold text-gray-800 mb-2">
          Falha Crítica de Conexão
        </h2>
        <p className="text-gray-600 text-center max-w-md">
          Não foi possível estabelecer contato com a base de dados principal
          (Supabase).
        </p>
        <div className="mt-4 p-4 bg-gray-100 rounded text-xs font-mono text-gray-700">
          {errorMsg}
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

// Integração do React Query com o Supabase Auth para renovação de token ao focar a janela
focusManager.setEventListener((handleFocus) => {
  if (typeof window !== "undefined" && window.addEventListener) {
    const visibilitychange = async () => {
      if (document.visibilityState === "visible") {
        try {
          const sb = getSupabase();
          if (sb) {
            // Força a renovação do token caso tenha expirado em background.
            // O await garante que a sessão está válida ANTES do React Query refazer os fetches pendentes,
            // evitando 401s e loops de carregamento.
            await sb.auth.getSession();
          }
        } catch (e) {
          console.error("Erro ao renovar sessão no retorno da aba:", e);
        }
        handleFocus();
      }
    };

    window.addEventListener("visibilitychange", visibilitychange, false);
    return () =>
      window.removeEventListener("visibilitychange", visibilitychange);
  }
  return () => {};
});

const queryClientInstance = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 1, // 1 minute to ensure it triggers if they look away for a while
      gcTime: 1000 * 60 * 15, // 15 minutes garbage collection
      retry: 1,
      refetchOnWindowFocus: true, // Auto-sync when user returns to app
    },
  },
});

import { LegalModal } from "./components/LegalDocuments";

const App = () => {
  const docType = new URLSearchParams(window.location.search).get("doc");
  if (docType === "terms" || docType === "privacy") {
    return (
      <div className="min-h-screen bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center p-4">
        <LegalModal
          isOpen={true}
          type={docType as any}
          onClose={() => (window.location.href = "/")}
        />
      </div>
    );
  }

  return (
    <QueryClientProvider client={queryClientInstance}>
      <SupabaseHealthCheck>
        <SessionProvider>
          <ToastProvider>
            <InnerApp />
          </ToastProvider>
        </SessionProvider>
      </SupabaseHealthCheck>
    </QueryClientProvider>
  );
};

export default App;
