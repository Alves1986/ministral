import { getSupabase } from "./client";

/**
 * Fluxo de novo ministério por link:
 * o admin da igreja gera um link (uso único, 7 dias) e o líder cria o
 * ministério dentro da organização, entrando como admin daquele ministério.
 */

export type MinistryCreationInviteStatus =
  | "valid"
  | "pending"
  | "expired"
  | "used"
  | "revoked"
  | "invalid";

export interface MinistryCreationInviteInfo {
  success: boolean;
  status: MinistryCreationInviteStatus;
  organization_id?: string;
  organization_name?: string;
  expires_at?: string;
  plan_type?: string;
  ministries_count?: number;
  ministries_limit?: number | null;
  plan_limit_reached?: boolean;
  message?: string | null;
}

export interface MinistryCreationInviteListItem {
  id: string;
  token: string;
  status: MinistryCreationInviteStatus;
  expires_at: string;
  used_at?: string | null;
  revoked_at?: string | null;
  created_at: string;
  created_ministry_label?: string | null;
}

export const MINISTRY_CREATION_PARAM = "new-ministry";
export const PENDING_NEW_MINISTRY_KEY = "pending_new_ministry_token";

/** Sigla sugerida a partir do nome (ex.: "Mídia e Som" -> "MIDIA-E-SO"). */
export function suggestMinistryCode(label: string): string {
  const normalized = (label || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 10)
    .replace(/-+$/g, "");
  return normalized || "MIN";
}

export function ministryCreationUrl(token: string): string {
  return `${window.location.origin}/?${MINISTRY_CREATION_PARAM}=${token}`;
}

export const createMinistryCreationInvite = async (orgId: string) => {
  const sb = getSupabase();
  if (!sb) return { success: false, message: "Supabase não inicializado." };
  const { data, error } = await sb.rpc("create_ministry_creation_invite", {
    p_org_id: orgId,
  });
  if (error) return { success: false, message: error.message };
  if (!data?.success) return { success: false, message: data?.message || "Erro ao gerar link." };
  return {
    success: true,
    inviteId: data.invite_id as string,
    token: data.token as string,
    url: ministryCreationUrl(data.token),
    expiresAt: data.expires_at as string,
  };
};

export const listMinistryCreationInvites = async (
  orgId: string,
): Promise<MinistryCreationInviteListItem[]> => {
  const sb = getSupabase();
  if (!sb || !orgId) return [];
  const { data, error } = await sb.rpc("list_ministry_creation_invites", {
    p_org_id: orgId,
  });
  if (error || !data?.success) return [];
  return (data.invites || []) as MinistryCreationInviteListItem[];
};

export const revokeMinistryCreationInvite = async (inviteId: string) => {
  const sb = getSupabase();
  if (!sb) return { success: false, message: "Supabase não inicializado." };
  const { data, error } = await sb.rpc("revoke_ministry_creation_invite", {
    p_invite_id: inviteId,
  });
  if (error) return { success: false, message: error.message };
  return { success: !!data?.success, message: data?.message };
};

export const getMinistryCreationInvite = async (
  token: string,
): Promise<MinistryCreationInviteInfo> => {
  const sb = getSupabase();
  if (!sb) {
    return { success: false, status: "invalid", message: "Erro de conexão com o servidor." };
  }
  const { data, error } = await sb.rpc("get_ministry_creation_invite", {
    p_token: String(token || "").trim(),
  });
  if (error || !data) {
    return {
      success: false,
      status: "invalid",
      message: "Não foi possível validar o link. Tente novamente.",
    };
  }
  return data as MinistryCreationInviteInfo;
};

export const confirmMinistryCreation = async (token: string, label: string) => {
  const sb = getSupabase();
  if (!sb) return { success: false, message: "Supabase não inicializado." };
  const { data, error } = await sb.rpc("confirm_ministry_creation", {
    p_token: String(token || "").trim(),
    p_label: label.trim(),
    p_code: suggestMinistryCode(label),
  });
  if (error) return { success: false, message: error.message };
  return {
    success: !!data?.success,
    code: data?.code as string | undefined,
    message: data?.message as string | undefined,
    ministryId: data?.ministry_id as string | undefined,
  };
};
