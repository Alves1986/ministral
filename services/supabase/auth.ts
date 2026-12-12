import { getSupabase, getSupabaseAnonHeaders } from "./client";
import { notifySuperAdmins } from "./notifications";
import { log } from "../../utils/logger";
import { setSavedLocalUserFunctions } from "../../utils/swapUtils";
import { getPlanLimits, getPlanType, calculateNewOrgTrialEndsAt } from "../../utils/planPolicy";

export const loginWithEmail = async (email: string, pass: string) => {
  const sb = getSupabase();
  if (!sb)
    return { success: false, message: "Erro: Supabase não inicializado." };
  const { data, error } = await (sb.auth as any).signInWithPassword({
    email,
    password: pass,
  });
  if (error) return { success: false, message: error.message };
  return { success: true, data };
};

export const loginWithGoogle = async () => {
  const sb = getSupabase();
  if (!sb)
    return { success: false, message: "Erro: Supabase não inicializado." };
  
  // Preserva o invite token na URL de redirect, se existir
  const currentUrl = new URL(window.location.href);
  const inviteToken = currentUrl.searchParams.get('invite');
  const redirectUrl = new URL(window.location.origin);
  if (inviteToken) {
    redirectUrl.searchParams.set('invite', inviteToken);
    // Salva no localStorage como fallback (Supabase pode strippar query params)
    localStorage.setItem('pending_invite_token', inviteToken);
  }

  const { data, error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: redirectUrl.toString()
    }
  });

  if (error) return { success: false, message: error.message };
  return { success: true, data };
};

/**
 * Inicia o fluxo de cadastro via Google para um membro convidado.
 * Salva o invite token e roles selecionados no localStorage antes de redirecionar.
 */
export const registerWithGoogleInvite = async (
  token: string,
  selectedRoles: string[],
) => {
  const sb = getSupabase();
  if (!sb)
    return { success: false, message: "Erro: Supabase não inicializado." };

  // Salva dados do convite no localStorage para recuperar após redirect
  localStorage.setItem('pending_invite_token', token);
  localStorage.setItem('pending_invite_roles', JSON.stringify(selectedRoles));

  const redirectUrl = new URL(window.location.origin);
  redirectUrl.searchParams.set('invite', token);

  const { data, error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: redirectUrl.toString()
    }
  });

  if (error) return { success: false, message: error.message };
  return { success: true, data };
};

/**
 * Formata telefone/WhatsApp brasileiro aceitando 10 ou 11 dígitos:
 * (DD) XXXX-XXXX ou (DD) XXXXX-XXXX
 */
export const formatInviteWhatsapp = (raw: string): string => {
  const digits = String(raw || "").replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
};

/**
 * Valida WhatsApp formatado com 10 ou 11 dígitos: (DD) XXXX-XXXX ou (DD) XXXXX-XXXX
 */
export const isValidInviteWhatsapp = (value: string): boolean => {
  return /^\(\d{2}\) \d{4,5}-\d{4}$/.test(String(value || "").trim());
};

function parseInviteLabelMetadata(rawLabel?: string | null): {
  ministry_name?: string;
  roles?: string[];
} {
  if (!rawLabel) return {};
  try {
    if (rawLabel.trim().startsWith("{")) {
      const parsed = JSON.parse(rawLabel);
      return {
        ministry_name:
          typeof parsed.ministry_name === "string" ? parsed.ministry_name : undefined,
        roles: Array.isArray(parsed.roles) ? parsed.roles : undefined,
      };
    }
  } catch {
    // Label simples legado
  }
  return { ministry_name: rawLabel };
}

const isVitestEnv = (): boolean =>
  typeof process !== "undefined" && Boolean(process.env?.VITEST);

/**
 * Aceita um convite para um usuário já autenticado (Google OAuth ou login em conta existente).
 * Prioriza execução administrativa server-side (/api/invite/accept ou Edge Function accept-invite)
 * e mantém fallback resiliente caso o ambiente ainda esteja na versão anterior da Edge Function.
 */
export const acceptInviteForAuthenticatedUser = async (
  token: string,
  selectedRoles: string[] = [],
): Promise<{
  success: boolean;
  message?: string;
}> => {
  const sb = getSupabase();
  if (!sb) return { success: false, message: "Supabase não inicializado." };

  const cleanToken = String(token || "").trim();
  if (!cleanToken) return { success: false, message: "Token de convite inválido." };

  try {
    const {
      data: { session },
    } = await sb.auth.getSession();
    const accessToken = session?.access_token || "";

    // 1. Tentar rota serverless Vercel (/api/invite/accept) quando em runtime real
    if (!isVitestEnv() && typeof fetch !== "undefined" && accessToken) {
      try {
        const apiRes = await fetch("/api/invite/accept", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            mode: "authenticated",
            token: cleanToken,
            accessToken,
            functions: selectedRoles,
          }),
        });
        if (apiRes.ok) {
          const apiJson = await apiRes.json();
          if (apiJson && !apiJson.fallback_required) {
            return apiJson;
          }
        }
      } catch {
        // Prosseguir para Edge Function
      }
    }

    // 2. Tentar Edge Function accept-invite em modo autenticado
    if (accessToken) {
      const anonHeaders = getSupabaseAnonHeaders();
      const { data: fnData, error: fnError } = await sb.functions.invoke(
        "accept-invite",
        {
          body: {
            mode: "authenticated",
            token: cleanToken,
            accessToken,
            functions: selectedRoles,
          },
          ...(anonHeaders ? { headers: anonHeaders } : {}),
        },
      );

      if (!fnError && fnData && fnData.message !== "Dados incompletos") {
        if (fnData.success) {
          return { success: true };
        }
        return {
          success: false,
          message: fnData.message || "Não foi possível aceitar o convite.",
        };
      }
    }

    // 3. Fallback direto via cliente autenticado (compatibilidade com Edge Function legada)
    const { data: invite, error: inviteError } = await sb
      .from("invite_tokens")
      .select("*")
      .eq("token", cleanToken)
      .maybeSingle();

    if (
      inviteError ||
      !invite ||
      invite.used ||
      new Date() > new Date(invite.expires_at)
    ) {
      return { success: false, message: "Convite inválido ou já utilizado." };
    }

    const {
      data: { user },
    } = await sb.auth.getUser();
    if (!user) {
      return { success: false, message: "Usuário não autenticado." };
    }

    let profile: Record<string, any> | null = null;
    for (let i = 0; i < 12; i++) {
      const { data } = await sb
        .from("profiles")
        .select("id, name, organization_id, allowed_ministries, is_admin, is_super_admin")
        .eq("id", user.id)
        .maybeSingle();
      if (data) {
        profile = data;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }

    const prevAllowed = Array.isArray(profile?.allowed_ministries)
      ? profile.allowed_ministries.filter(Boolean)
      : [];
    const mergedAllowed = Array.from(new Set([...prevAllowed, invite.ministry_id]));

    const { error: profileError } = await sb
      .from("profiles")
      .update({
        name:
          profile?.name ||
          user.user_metadata?.full_name ||
          user.user_metadata?.name ||
          user.email?.split("@")[0] ||
          "Usuário",
        email: user.email,
        organization_id: profile?.organization_id || invite.organization_id,
        ministry_id: invite.ministry_id,
        allowed_ministries: mergedAllowed,
        is_admin: profile?.is_admin ?? false,
        is_super_admin: profile?.is_super_admin ?? false,
      })
      .eq("id", user.id);

    if (profileError) {
      console.error("[acceptInviteForAuthenticatedUser] Erro ao atualizar perfil:", profileError);
      return {
        success: false,
        message: "Erro ao configurar perfil: " + profileError.message,
      };
    }

    const { data: existingMember } = await sb
      .from("ministry_members")
      .select("id, functions")
      .eq("profile_id", user.id)
      .eq("ministry_id", invite.ministry_id)
      .maybeSingle();

    if (existingMember) {
      await sb
        .from("ministry_members")
        .update({
          functions:
            selectedRoles.length > 0
              ? selectedRoles
              : existingMember.functions || [],
        })
        .eq("id", existingMember.id);
    } else {
      const { error: memberError } = await sb.from("ministry_members").insert({
        profile_id: user.id,
        ministry_id: invite.ministry_id,
        role: "member",
        functions: selectedRoles,
      });
      if (memberError) {
        console.error("[acceptInviteForAuthenticatedUser] Erro ao vincular membro:", memberError);
        return {
          success: false,
          message: "Erro ao vincular ao ministério: " + memberError.message,
        };
      }
    }

    await sb
      .from("invite_tokens")
      .update({ used: true })
      .eq("token", cleanToken);

    await notifySuperAdmins(
      "Novo Membro Registrado via Convite",
      `O usuário ${user.user_metadata?.full_name || user.email} entrou no ministério por link de convite.`,
      "members",
      invite.ministry_id,
      invite.organization_id,
    );

    return { success: true };
  } catch (err: unknown) {
    console.error("[acceptInviteForAuthenticatedUser] Erro crítico:", err);
    return {
      success: false,
      message: err instanceof Error ? err.message : "Erro desconhecido.",
    };
  }
};

/**
 * Processa o convite pendente após o redirect do Google OAuth.
 * Chamado quando detecta um pending_invite_token + usuário logado.
 */
export const processGoogleInviteAfterRedirect = async (): Promise<{
  success: boolean;
  message?: string;
}> => {
  const pendingToken = localStorage.getItem("pending_invite_token");
  const pendingRoles = localStorage.getItem("pending_invite_roles");

  if (!pendingToken) {
    return { success: false, message: "Nenhum convite pendente." };
  }

  let roles: string[] = [];
  try {
    roles = pendingRoles ? JSON.parse(pendingRoles) : [];
  } catch {
    roles = [];
  }

  const result = await acceptInviteForAuthenticatedUser(pendingToken, roles);
  clearPendingInvite();
  return result;
};

/** Limpa dados de convite pendente do localStorage */
export const clearPendingInvite = () => {
  localStorage.removeItem('pending_invite_token');
  localStorage.removeItem('pending_invite_roles');
};

export const logout = async () => {
  const sb = getSupabase();
  if (!sb) return;
  try {
    await sb.auth.signOut();
  } catch (e) {
    // Mesmo com erro no signOut, limpar estado local
    console.warn("[logout] signOut error (safe to ignore):", e);
  }
};

export const updateUserProfile = async (
  name: string,
  whatsapp: string,
  avatar_url: string | undefined,
  ministry_functions: string[] | undefined,
  birthDate: string | undefined,
  ministryId: string,
  orgId: string,
) => {
  const sb = getSupabase();
  if (!sb) return;
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return;

  let finalAvatarUrl: string | undefined = undefined;

  if (avatar_url && avatar_url.startsWith("data:image")) {
    // Converter base64 para Blob e fazer upload no Storage
    const base64Data = avatar_url.split(",")[1];
    const mimeType = avatar_url.split(";")[0].split(":")[1];
    try {
      const byteCharacters = atob(base64Data);
      const byteArray = new Uint8Array(byteCharacters.length);
      for (let i = 0; i < byteCharacters.length; i++) {
        byteArray[i] = byteCharacters.charCodeAt(i);
      }
      const blob = new Blob([byteArray], { type: mimeType });
      // Using user.id as the folder name. This is the standard Supabase RLS pattern:
      // (storage.foldername(name))[1] == auth.uid()
      const fileName = `${user.id}/${Date.now()}.jpg`;
      const { data: uploadData, error: uploadError } = await sb.storage
        .from("avatars")
        .upload(fileName, blob, { upsert: true, contentType: "image/jpeg" });

      if (uploadError) {
        console.error("Avatar upload error:", uploadError);
        throw new Error(
          "Falha ao enviar arquivo para o Supabase: " + uploadError.message,
        );
      }

      if (uploadData) {
        const { data: urlData } = sb.storage
          .from("avatars")
          .getPublicUrl(fileName);
        finalAvatarUrl = urlData.publicUrl;
      }
    } catch (e) {
      console.error("Failed to decode avatar base64", e);
      throw new Error("Formato de imagem inválido.");
    }
  } else if (avatar_url && avatar_url.startsWith("http")) {
    finalAvatarUrl = avatar_url; // ja e uma URL publica, manter
  }

  if (Array.isArray(ministry_functions) && ministryId) {
    setSavedLocalUserFunctions(ministryId, user.id, ministry_functions);

    const { data: existingRows } = await sb
      .from("ministry_members")
      .select("id")
      .eq("profile_id", user.id)
      .eq("ministry_id", ministryId);

    if (Array.isArray(existingRows) && existingRows.length > 0) {
      await sb
        .from("ministry_members")
        .update({ functions: ministry_functions })
        .eq("profile_id", user.id)
        .eq("ministry_id", ministryId);
    } else {
      await sb.from("ministry_members").insert({
        profile_id: user.id,
        ministry_id: ministryId,
        role: "member",
        functions: ministry_functions,
      });
    }
  }

  const updates: any = { name, whatsapp, birth_date: birthDate };
  if (finalAvatarUrl) updates.avatar_url = finalAvatarUrl;
  await sb.from("profiles").update(updates).eq("id", user.id);
};

export const checkMemberLimit = async (
  ministryId: string,
  orgId: string,
  plan_type: string,
): Promise<{ allowed: boolean; reason?: string }> => {
  const normalizedPlan = getPlanType(plan_type);
  const limits = getPlanLimits(normalizedPlan);
  if (!Number.isFinite(limits.membersPerMinistry)) return { allowed: true };
  const sb = getSupabase();
  if (!sb) return { allowed: false, reason: "Sem conexão" };
  const { count } = await sb
    .from("ministry_members")
    .select("id", { count: "exact", head: true })
    .eq("ministry_id", ministryId);

  if ((count || 0) >= limits.membersPerMinistry) {
    return {
      allowed: false,
      reason:
        `O plano ${normalizedPlan.toUpperCase()} permite no máximo ${limits.membersPerMinistry} membros por ministério. Faça upgrade para ampliar sua equipe.`,
    };
  }
  return { allowed: true };
};

export const createInviteToken = async (
  ministryId: string,
  orgId: string,
  label?: string,
  userId?: string,
) => {
  const sb = getSupabase();
  if (!sb)
    return { success: false, message: "Erro: Supabase não inicializado." };

  try {
    let uId = userId;
    if (!uId) {
      const {
        data: { user },
      } = await sb.auth.getUser();
      uId = user?.id;
    }

    if (!uId) return { success: false, message: "Usuário não autenticado." };

    // Gerar token seguro usando crypto API (obrigatório em runtimes modernos)
    let token = "";
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      token = crypto.randomUUID();
    } else if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      const array = new Uint8Array(16);
      crypto.getRandomValues(array);
      token = Array.from(array, b => b.toString(16).padStart(2, '0')).join('');
    } else {
      throw new Error("Crypto API não disponível — não é possível gerar token seguro");
    }

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    // Buscar funções cadastradas no ministério para gravar nos metadados do convite (resiliência offline/fallback)
    let serializedLabel: string | null = label || null;
    try {
      const { data: settingsData } = await sb
        .from("ministry_settings")
        .select("roles, display_name")
        .eq("ministry_id", ministryId)
        .eq("organization_id", orgId)
        .maybeSingle();

      const resolvedMinistryName = label || settingsData?.display_name || undefined;
      const rolesList = Array.isArray(settingsData?.roles) ? settingsData.roles : [];
      if (resolvedMinistryName || rolesList.length > 0) {
        serializedLabel = JSON.stringify({
          ministry_name: resolvedMinistryName,
          roles: rolesList,
        });
      }
    } catch {
      // Se falhar a leitura opcional de roles, segue normalmente
    }

    const payload: Record<string, unknown> = {
      token,
      organization_id: orgId,
      ministry_id: ministryId,
      created_by: uId,
      expires_at: expiresAt.toISOString(),
      used: false,
    };
    if (serializedLabel) {
      payload.label = serializedLabel;
    }

    const { error } = await sb.from("invite_tokens").insert(payload);

    if (error) {
      console.error("[createInviteToken] Error inserting token:", error);
      return { success: false, message: error.message };
    }

    const url = `${window.location.origin}/?invite=${token}`;
    return { success: true, url };
  } catch (err: any) {
    console.error("[createInviteToken] Critical error:", err);
    return {
      success: false,
      message: err.message || "Erro desconhecido ao gerar link.",
    };
  }
};

export const validateInviteToken = async (token: string) => {
  const sb = getSupabase();
  if (!sb) return { valid: false, message: "Erro de conexão com o servidor." };

  const cleanToken = String(token || "").trim();
  if (!cleanToken) {
    return { valid: false, message: "Convite inválido ou expirado." };
  }

  const mapInvitePayload = (raw: any) => ({
    token: raw.token || cleanToken,
    orgId: raw.organization_id || raw.orgId,
    organizationName: raw.organization_name || raw.organizationName,
    ministryId: raw.ministry_id || raw.ministryId,
    ministryName: raw.ministry_name || raw.ministryName || "Ministério",
    ministry_functions: raw.ministry_functions || raw.roles || [],
  });

  try {
    // 1. Tentar rota serverless (/api/invite/validate) em runtime web
    if (!isVitestEnv() && typeof fetch !== "undefined") {
      try {
        const apiRes = await fetch("/api/invite/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: cleanToken }),
        });
        if (apiRes.ok) {
          const apiJson = await apiRes.json();
          if (apiJson && !apiJson.fallback_required && typeof apiJson.valid === "boolean") {
            if (!apiJson.valid) {
              return {
                valid: false,
                message: apiJson.message || "Convite inválido ou expirado.",
              };
            }
            return {
              valid: true,
              data: mapInvitePayload(apiJson.data || {}),
            };
          }
        }
      } catch {
        // Prosseguir para Edge Function / RPC
      }
    }

    // 2. Chamar Edge Function validate-invite com chave anon explícita
    //    (evita erro 401 caso o navegador tenha JWT antigo expirado e contorna bloqueio 42501 na RPC)
    const anonHeaders = getSupabaseAnonHeaders();
    const { data: fnRes, error: fnError } = await sb.functions.invoke(
      "validate-invite",
      {
        body: { token: cleanToken },
        ...(anonHeaders ? { headers: anonHeaders } : {}),
      },
    );

    if (!fnError && fnRes && typeof fnRes.valid === "boolean") {
      if (!fnRes.valid) {
        return {
          valid: false,
          message: fnRes.message || "Convite inválido ou expirado.",
        };
      }

      const mapped = mapInvitePayload(fnRes.data || {});

      // Se a Edge Function remota ainda não retornou as funções do ministério,
      // enriquecer via metadados de invite_tokens.label caso disponíveis
      if (!mapped.ministry_functions || mapped.ministry_functions.length === 0) {
        try {
          const { data: tokenRow } = await sb
            .from("invite_tokens")
            .select("label")
            .eq("token", cleanToken)
            .maybeSingle();
          const labelMeta = parseInviteLabelMetadata(tokenRow?.label);
          if (labelMeta.roles && labelMeta.roles.length > 0) {
            mapped.ministry_functions = labelMeta.roles;
          }
          if (
            (!mapped.ministryName || mapped.ministryName === "Ministério") &&
            labelMeta.ministry_name
          ) {
            mapped.ministryName = labelMeta.ministry_name;
          }
        } catch {
          // Segue sem falha
        }
      }

      return {
        valid: true,
        data: mapped,
      };
    }

    // 3. Fallback para RPC validate_invite
    const { data: invite, error } = await sb.rpc("validate_invite", {
      p_token: cleanToken,
    });

    if (error) {
      const errMsg = (error.message || fnError?.message || "").toLowerCase();
      const isNetworkError =
        errMsg.includes("fetch") ||
        errMsg.includes("network") ||
        (typeof navigator !== "undefined" && !navigator.onLine);

      return {
        valid: false,
        message: isNetworkError
          ? "Erro de conexão. Verifique sua internet."
          : "Convite inválido ou expirado.",
        isNetworkError,
      };
    }

    if (!invite) {
      return { valid: false, message: "Convite inválido ou expirado." };
    }

    return {
      valid: true,
      data: mapInvitePayload(invite),
    };
  } catch (e: any) {
    const isNetworkError =
      e.message?.toLowerCase().includes("fetch") ||
      e.message?.toLowerCase().includes("network") ||
      (typeof navigator !== "undefined" && !navigator.onLine);

    return {
      valid: false,
      message: isNetworkError
        ? "Erro de conexão. Verifique sua internet."
        : "Erro ao validar convite.",
      isNetworkError,
    };
  }
};

export const registerWithInvite = async (token: string, userData: any) => {
  const sb = getSupabase();
  if (!sb) return { success: false };

  const cleanToken = String(token || "").trim();
  const requestBody = {
    mode: "register",
    token: cleanToken,
    email: String(userData.email || "").trim().toLowerCase(),
    password: userData.password,
    name: String(userData.name || "").trim(),
    whatsapp: userData.whatsapp || null,
    birthDate: userData.birthDate || null,
    functions: userData.roles || userData.ministry_functions || [],
  };

  try {
    let responseData: any = null;

    // 1. Tentar rota serverless (/api/invite/accept) quando disponível
    if (!isVitestEnv() && typeof fetch !== "undefined") {
      try {
        const apiRes = await fetch("/api/invite/accept", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestBody),
        });
        if (apiRes.ok) {
          const apiJson = await apiRes.json();
          if (apiJson && !apiJson.fallback_required) {
            responseData = apiJson;
          }
        }
      } catch {
        // Fallback para Edge Function
      }
    }

    // 2. Fallback / Caminho padrão via Edge Function accept-invite com chave anon explícita
    if (!responseData) {
      const anonHeaders = getSupabaseAnonHeaders();
      const { data, error } = await sb.functions.invoke("accept-invite", {
        body: requestBody,
        ...(anonHeaders ? { headers: anonHeaders } : {}),
      });

      if (error) {
        console.error("[registerWithInvite] Edge function error:", error);
        return {
          success: false,
          message: error.message || "Erro desconhecido ao processar convite.",
        };
      }
      responseData = data;
    }

    if (responseData && responseData.success === false) {
      return responseData; // Pode conter isExistingUser, message, etc.
    }

    // Fazer login imediatamente para que o novo membro já entre autenticado no painel
    const { data: signInData, error: signInError } = await sb.auth.signInWithPassword({
      email: requestBody.email,
      password: userData.password,
    });

    if (signInError) {
      console.warn("Login automático falhou após cadastro:", signInError);
    } else {
      // Auto-reparo imediato: caso a Edge Function remota legada não tenha criado
      // o vínculo em ministry_members (ex: erro PGRST204 por coluna organization_id inexistente),
      // garantimos a inserção das funções escolhidas sem depender de organization_id.
      try {
        const loggedUserId = signInData?.user?.id || responseData?.data?.user_id;
        let resolvedUserId = loggedUserId;
        if (!resolvedUserId) {
          const { data: userRes } = await sb.auth.getUser();
          resolvedUserId = userRes?.user?.id;
        }

        if (resolvedUserId) {
          const { data: prof } = await sb
            .from("profiles")
            .select("ministry_id")
            .eq("id", resolvedUserId)
            .maybeSingle();

          const targetMinistryId =
            responseData?.data?.ministry_id || prof?.ministry_id;

          if (targetMinistryId) {
            if (Array.isArray(requestBody.functions) && requestBody.functions.length > 0) {
              setSavedLocalUserFunctions(targetMinistryId, resolvedUserId, requestBody.functions);
            }

            const { data: existingMm } = await sb
              .from("ministry_members")
              .select("id, functions")
              .eq("profile_id", resolvedUserId)
              .eq("ministry_id", targetMinistryId)
              .maybeSingle();

            if (!existingMm) {
              await sb.from("ministry_members").insert({
                profile_id: resolvedUserId,
                ministry_id: targetMinistryId,
                role: "member",
                functions: requestBody.functions,
              });
            } else if (
              Array.isArray(requestBody.functions) &&
              requestBody.functions.length > 0 &&
              (!Array.isArray(existingMm.functions) || existingMm.functions.length === 0)
            ) {
              await sb
                .from("ministry_members")
                .update({ functions: requestBody.functions })
                .eq("id", existingMm.id);
            }
          }
        }
      } catch (healErr) {
        console.warn("[registerWithInvite] Falha não bloqueante no auto-vínculo ministry_members:", healErr);
      }
    }

    return { success: true };
  } catch (err: any) {
    console.error("[registerWithInvite] Exception:", err);
    return { success: false, message: err.message || "Erro de conexão." };
  }
};

export const registerNewOrganization = async (data: {
  name: string;
  email: string;
  password: string;
  whatsapp: string;
  /** Consentimento opcional p/ contato de onboarding no WhatsApp. */
  whatsappOptIn?: boolean;
  churchName: string;
  slug: string;
  ministryName: string;
}) => {
  const sb = getSupabase();
  if (!sb)
    return { success: false, message: "Erro: Supabase não inicializado." };

  const { data: authData, error: authError } = await (sb.auth as any).signUp({
    email: data.email,
    password: data.password,
  });

  if (authError) return { success: false, message: authError.message };
  const userId = authData.user?.id;
  if (!userId) return { success: false, message: "Erro ao criar usuário" };

  const { error: rpcError } = await sb.rpc("setup_new_tenant", {
    p_user_id: userId,
    p_name: data.name,
    p_whatsapp: data.whatsapp,
    p_church_name: data.churchName,
    p_slug: data.slug,
  });

  if (rpcError) {
    await sb.auth.signOut();
    return { success: false, message: rpcError.message };
  }

  // Update ministry name and activate 3 months Enterprise trial
  try {
    const { data: profile } = await sb
      .from("profiles")
      .select("ministry_id, organization_id")
      .eq("id", userId)
      .single();

    // Consentimento de WhatsApp (checkbox opcional do cadastro): grava no
    // perfil antes do disparo do webhook de onboarding, que lê do banco.
    // Não bloqueante: se a migration 20261212_profiles_whatsapp_opt_in ainda
    // não foi aplicada, o update falha, o cadastro segue e o payload vai
    // com whatsapp_opt_in false.
    if (data.whatsappOptIn) {
      const { error: optInError } = await sb
        .from("profiles")
        .update({
          whatsapp_opt_in: true,
          whatsapp_opt_in_at: new Date().toISOString(),
        })
        .eq("id", userId);
      if (optInError) {
        console.warn(
          "[registerNewOrganization] Falha ao gravar consentimento de WhatsApp:",
          optInError,
        );
      }
    }

    if (profile?.organization_id) {
      const trialEndsAt = calculateNewOrgTrialEndsAt();
      const { error: orgUpdateError } = await sb
        .from("organizations")
        .update({
          plan_type: "enterprise",
          billing_status: "trial",
          trial_ends_at: trialEndsAt.toISOString(),
          payment_gateway: "asaas",
          ai_enabled: true,
          ai_tier: "enterprise",
          ai_weekly_limit: 999999,
          ai_allowed_models: "all",
        })
        .eq("id", profile.organization_id);

      if (orgUpdateError) {
        console.warn(
          "[registerNewOrganization] Falha ao configurar organização no plano Enterprise:",
          orgUpdateError,
        );
      }
    }

    if (profile?.ministry_id) {
      await sb
        .from("organization_ministries")
        .update({ label: data.ministryName })
        .eq("id", profile.ministry_id);
      await sb
        .from("ministry_settings")
        .update({ display_name: data.ministryName })
        .eq("ministry_id", profile.ministry_id);
    }
  } catch (nameUpdateError) {
    // Nao bloquear o cadastro por falha na atualizacao do nome
    console.warn(
      "[registerNewOrganization] Falha ao atualizar nome do ministerio:",
      nameUpdateError,
    );
  }

  // Notify super admins
  await notifySuperAdmins(
    "Nova Organização Criada",
    `A organização ${data.churchName} acabou de se cadastrar no sistema.`,
    "super-admin",
  );

  // Webhook de onboarding (church.registered): o navegador só avisa a rota de
  // servidor, que lê os dados do banco e assina com o segredo. Fire-and-forget
  // com keepalive: nunca trava nem falha o cadastro se o receptor cair.
  try {
    const {
      data: { session },
    } = await sb.auth.getSession();
    if (session?.access_token) {
      void fetch("/api/hooks/church-registered", {
        method: "POST",
        keepalive: true,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          source:
            typeof document !== "undefined" && document.referrer
              ? document.referrer
              : "ministral.app",
        }),
      }).catch(() => {
        // Onboarding é best-effort; cadastro já concluído.
      });
    }
  } catch {
    // Nunca bloquear o cadastro por causa do webhook de onboarding.
  }

  return { success: true, message: "Organização criada com sucesso!" };
};

export const uploadOrganizationLogo = async (
  orgId: string,
  file: File | null,
): Promise<string | null> => {
  const sb = getSupabase();
  if (!sb) {
    console.error("[uploadOrganizationLogo] No Supabase client");
    return null;
  }

  // Se o arquivo for nulo, remover a logo
  if (!file) {
    log("[uploadOrganizationLogo] Removing logo for org:", orgId);
    const { error: updateError } = await sb
      .from("organizations")
      .update({ logo_url: null })
      .eq("id", orgId);

    if (updateError) {
      console.error(
        "[uploadOrganizationLogo] Error removing logo from DB:",
        updateError,
      );
      return null;
    }
    return ""; // Retorna string vazia para indicar sucesso na remoção
  }

  const ext = file.name.split(".").pop() || "png";
  // Usando o prefixo 'avatars/' pois sabemos que o bucket 'avatars' tem políticas para esse prefixo
  const fileName = `avatars/logos/${orgId}_${Date.now()}.${ext}`;

  log("[uploadOrganizationLogo] Starting upload...", {
    fileName,
    type: file.type,
    size: file.size,
  });

  const { error: uploadError } = await sb.storage
    .from("avatars")
    .upload(fileName, file, {
      upsert: true,
      contentType: file.type || "image/png",
    });

  if (uploadError) {
    console.error("[uploadOrganizationLogo] Upload error:", uploadError);
    return null;
  }

  const { data } = sb.storage.from("avatars").getPublicUrl(fileName);
  const publicUrl = data.publicUrl + "?t=" + Date.now(); // cache bust

  log("[uploadOrganizationLogo] Upload successful, updating database...", {
    publicUrl,
  });

  const { error: updateError } = await sb
    .from("organizations")
    .update({ logo_url: publicUrl })
    .eq("id", orgId);

  if (updateError) {
    console.error(
      "[uploadOrganizationLogo] Database update error:",
      updateError,
    );
  }

  return publicUrl;
};
