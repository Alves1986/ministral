import React, { useEffect, useState } from "react";
import {
  AlertOctagon,
  ArrowRight,
  Building2,
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  User,
} from "lucide-react";
import {
  confirmMinistryCreation,
  getMinistryCreationInvite,
  getSupabase,
  MINISTRY_CREATION_PARAM,
  PENDING_NEW_MINISTRY_KEY,
  type MinistryCreationInviteInfo,
} from "../services/supabaseService";
import { useSession } from "../context/SessionContext";
import { isValidEmail } from "../utils/validation";
import { MinistryIcon } from "./MinistryIcon";

interface Props {
  token: string;
  onClear: () => void;
}

/**
 * Página pública do link de novo ministério.
 * O líder confere a igreja, define o nome do ministério e confirma;
 * entra como administrador daquele ministério.
 */
export const MinistryCreationInviteScreen: React.FC<Props> = ({ token, onClear }) => {
  const { refreshSession } = useSession();
  const [status, setStatus] = useState<"loading" | "ready" | "invalid" | "success">("loading");
  const [info, setInfo] = useState<MinistryCreationInviteInfo | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [ministryName, setMinistryName] = useState("");
  const [isLoggedIn, setIsLoggedIn] = useState<boolean | null>(null);
  const [mode, setMode] = useState<"login" | "signup">("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [planLimit, setPlanLimit] = useState(false);

  useEffect(() => {
    const load = async () => {
      const res = await getMinistryCreationInvite(token);
      setInfo(res);
      if (!res.success) {
        setErrorMsg(res.message || "Link inválido ou expirado.");
        setStatus("invalid");
        return;
      }
      setPlanLimit(!!res.plan_limit_reached);
      const sb = getSupabase();
      if (sb) {
        const { data } = await sb.auth.getSession();
        setIsLoggedIn(!!data.session?.user);
      } else {
        setIsLoggedIn(false);
      }
      setStatus("ready");
    };
    load();
  }, [token]);

  const finishSuccess = async () => {
    localStorage.removeItem(PENDING_NEW_MINISTRY_KEY);
    setStatus("success");
    try {
      await refreshSession();
    } catch {
      // sessão será recarregada no próximo acesso
    }
    setTimeout(() => onClear(), 1500);
  };

  const doConfirm = async () => {
    const res = await confirmMinistryCreation(token, ministryName);
    if (res.success) {
      await finishSuccess();
      return true;
    }
    if (res.code === "plan_limit") setPlanLimit(true);
    setErrorMsg(res.message || "Não foi possível criar o ministério.");
    return false;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    if (ministryName.trim().length < 2) {
      setErrorMsg("Informe o nome do novo ministério.");
      return;
    }
    const sb = getSupabase();
    if (!sb) {
      setErrorMsg("Erro de conexão com o servidor.");
      return;
    }
    setSubmitting(true);
    try {
      if (!isLoggedIn) {
        if (!isValidEmail(email) || password.length < 6) {
          setErrorMsg("Informe um e-mail válido e uma senha com pelo menos 6 caracteres.");
          return;
        }
        if (mode === "signup") {
          if (name.trim().length < 2) {
            setErrorMsg("Informe seu nome.");
            return;
          }
          const { data, error } = await sb.auth.signUp({
            email: email.trim().toLowerCase(),
            password,
            options: { data: { name: name.trim(), full_name: name.trim() } },
          });
          if (error) throw error;
          if (!data.session) {
            setErrorMsg(
              "Conta criada. Confirme seu e-mail e abra este mesmo link de novo para concluir a criação do ministério.",
            );
            return;
          }
        } else {
          const { error } = await sb.auth.signInWithPassword({
            email: email.trim().toLowerCase(),
            password,
          });
          if (error) throw error;
        }
        setIsLoggedIn(true);
      }
      await doConfirm();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao concluir. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    const sb = getSupabase();
    if (!sb) return;
    localStorage.setItem(PENDING_NEW_MINISTRY_KEY, token);
    await sb.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/?${MINISTRY_CREATION_PARAM}=${token}`,
      },
    });
  };

  if (status === "loading") {
    return (
      <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center text-white">
        <Loader2 className="animate-spin text-ministral-500 mb-4" size={32} />
        <p className="text-sm font-medium text-zinc-400">Validando link...</p>
      </div>
    );
  }

  if (status === "invalid") {
    return (
      <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 bg-red-500/10 rounded-full flex items-center justify-center mb-6">
          <AlertOctagon className="text-red-500" size={32} />
        </div>
        <h1 className="text-2xl font-bold text-white mb-2">Link indisponível</h1>
        <p className="text-zinc-400 mb-8 max-w-sm">{errorMsg}</p>
        <button
          onClick={onClear}
          className="bg-zinc-800 hover:bg-zinc-700 text-white px-6 py-3 rounded-xl font-bold transition-all"
        >
          Ir para Login
        </button>
      </div>
    );
  }

  if (status === "success") {
    return (
      <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 bg-ministral-500/10 rounded-full flex items-center justify-center mb-6">
          <CheckCircle2 className="text-ministral-500" size={32} />
        </div>
        <h1 className="text-2xl font-bold text-white mb-2">Ministério criado!</h1>
        <p className="text-zinc-400 mb-4">
          Você é o administrador de {ministryName}. Redirecionando para o painel...
        </p>
        <Loader2 className="animate-spin text-zinc-600" size={20} />
      </div>
    );
  }

  const inputClass =
    "w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-white outline-none focus:ring-1 focus:ring-ministral-500 text-sm";

  return (
    <div className="min-h-screen bg-zinc-950 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-zinc-900 border border-zinc-800 rounded-[2rem] p-8 shadow-2xl">
        <div className="text-center mb-6">
          <div className="inline-flex p-3 bg-ministral-500/10 rounded-2xl mb-4">
            <Building2 className="text-ministral-500" size={28} />
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Novo ministério</h1>
          <p className="text-zinc-400 text-sm mt-1">
            Você foi convidado a criar e liderar um novo ministério.
          </p>
        </div>

        <div className="bg-zinc-800/50 p-4 rounded-xl border border-zinc-700/50 mb-6">
          <p className="text-xs uppercase tracking-wide text-zinc-500 font-bold mb-1">Igreja</p>
          <p className="text-white font-bold flex items-center gap-2">
            <Building2 size={16} className="text-ministral-500" />
            {info?.organization_name || "Sua igreja"}
          </p>
          <p className="text-zinc-400 text-xs mt-2">
            Confira se é a sua igreja. Ao confirmar, o ministério nasce dentro dela e você entra
            como administrador dele.
          </p>
        </div>

        {planLimit && (
          <div className="bg-amber-500/10 border border-amber-500/30 text-amber-200 text-sm rounded-xl p-4 mb-6">
            A igreja atingiu o limite de ministérios do plano atual. O administrador precisa fazer
            upgrade para liberar o novo ministério — este link continua válido até expirar.
          </div>
        )}

        {errorMsg && (
          <div className="bg-red-500/10 border border-red-500/30 text-red-200 text-sm rounded-xl p-4 mb-6">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-sm font-bold text-zinc-300 block mb-1.5">
              Nome do novo ministério *
            </label>
            <div className="flex items-center gap-3">
              <MinistryIcon ministry={{ label: ministryName }} size={24} />
              <input
                type="text"
                required
                placeholder="Ex: Mídia"
                value={ministryName}
                onChange={(e) => setMinistryName(e.target.value)}
                className={inputClass}
              />
            </div>
            <p className="text-zinc-500 text-xs mt-1.5">
              O ícone nasce do nome do ministério. Depois, o administrador pode trocar nas configurações.
            </p>
          </div>

          {!isLoggedIn && (
            <>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setMode("signup")}
                  className={`flex-1 py-2.5 rounded-xl text-sm font-bold ${mode === "signup" ? "bg-ministral-500 text-white" : "bg-zinc-800 text-zinc-300"}`}
                >
                  Criar conta
                </button>
                <button
                  type="button"
                  onClick={() => setMode("login")}
                  className={`flex-1 py-2.5 rounded-xl text-sm font-bold ${mode === "login" ? "bg-ministral-500 text-white" : "bg-zinc-800 text-zinc-300"}`}
                >
                  Já tenho conta
                </button>
              </div>

              {mode === "signup" && (
                <div className="relative">
                  <User size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    placeholder="Seu nome"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className={`${inputClass} pl-9`}
                  />
                </div>
              )}
              <div className="relative">
                <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input
                  type="email"
                  placeholder="Seu e-mail"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={`${inputClass} pl-9`}
                />
              </div>
              <div className="relative">
                <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input
                  type="password"
                  placeholder="Senha (mín. 6 caracteres)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${inputClass} pl-9`}
                />
              </div>
            </>
          )}

          <button
            type="submit"
            disabled={submitting || planLimit}
            className="w-full bg-ministral-500 hover:bg-ministral-600 disabled:opacity-60 text-white py-3.5 rounded-xl font-bold transition-all flex items-center justify-center gap-2"
          >
            {submitting ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <>
                Confirmar e criar ministério <ArrowRight size={18} />
              </>
            )}
          </button>

          {!isLoggedIn && (
            <button
              type="button"
              onClick={handleGoogle}
              className="w-full bg-zinc-800 hover:bg-zinc-700 text-white py-3 rounded-xl font-bold transition-all text-sm"
            >
              Continuar com Google
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
