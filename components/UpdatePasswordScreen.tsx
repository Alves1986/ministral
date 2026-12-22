import React, { useEffect, useRef, useState } from 'react';
import { Lock, Eye, EyeOff, Loader2, Key, Check, X, Mail, ArrowRight } from 'lucide-react';
import { getSupabase } from '../services/supabase/client';
import { getSystemLogo } from '../utils/branding';
import {
  PASSWORD_POLICY_RULES,
  PASSWORD_RECOVERY_FLAG_KEY,
  PASSWORD_RECOVERY_VERIFIED_KEY,
  checkPasswordPolicy,
  isSessionExpiredAuthError,
  isValidEmail,
  normalizeEmail,
  parsePasswordRecoveryLink,
  recoveryTokenFingerprint,
  requestPasswordResetLink,
  runPasswordRecoveryVerification,
  translateAuthError,
} from '../utils/passwordRecovery';

interface UpdatePasswordScreenProps {
  /**
   * Senha salva: o App processa a sessão da conta recuperada e entra
   * direto nela (sem signOut, sem passar pela tela de login).
   */
  onPasswordUpdated: () => void;
  /** Cancelou: volta para a tela de login. */
  onCancel?: () => void;
}

type ScreenState = 'validating' | 'ready' | 'expired' | 'success';

function readVerifiedMarker(): { fingerprint: string; email: string } | null {
  try {
    const raw = sessionStorage.getItem(PASSWORD_RECOVERY_VERIFIED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { fingerprint?: string; email?: string };
    if (parsed.fingerprint && parsed.email) {
      return { fingerprint: parsed.fingerprint, email: parsed.email };
    }
  } catch {
    // sessionStorage indisponível ou marcador inválido: valida do zero.
  }
  return null;
}

export const UpdatePasswordScreen: React.FC<UpdatePasswordScreenProps> = ({
  onPasswordUpdated,
  onCancel,
}) => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [state, setState] = useState<ScreenState>('validating');
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  // Pedir um novo link sem sair desta tela (link expirado/inválido).
  const [requestEmail, setRequestEmail] = useState('');
  const [requestLoading, setRequestLoading] = useState(false);
  const [requestMsg, setRequestMsg] = useState('');
  const [requestError, setRequestError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const startedRef = useRef(false);

  const policy = checkPasswordPolicy(password);
  const passwordsMatch = password.length > 0 && password === confirmPassword;
  const canSubmit = policy.isValid && passwordsMatch && state === 'ready' && !loading;

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  useEffect(() => {
    // Uma abertura, uma validação: StrictMode/remount não chama verifyOtp
    // de novo (a segunda chamada já daria "expirado").
    if (startedRef.current) return;
    startedRef.current = true;

    (async () => {
      const sb = getSupabase();
      if (!sb) {
        setState('expired');
        return;
      }

      const link = parsePasswordRecoveryLink({
        pathname: window.location.pathname,
        search: window.location.search,
        hash: window.location.hash,
      });

      if (link.tokenHash) {
        // Reload depois de validar: o marcador da aba + a sessão da conta
        // recuperada seguram a tela, sem encerrar a sessão nem revalidar.
        const verified = readVerifiedMarker();
        if (verified && verified.fingerprint === recoveryTokenFingerprint(link.tokenHash)) {
          const { data } = await sb.auth.getSession();
          if (data.session?.user?.email === verified.email) {
            setAccountEmail(verified.email);
            setState('ready');
            return;
          }
        }

        // Ordem que faltava: encerra localmente a sessão que já existia
        // neste navegador (outra conta nunca aparece) e só então consome
        // o token. O GET do link, sozinho, não consome nada.
        const result = await runPasswordRecoveryVerification(link.tokenHash, {
          signOutLocal: () => sb.auth.signOut({ scope: 'local' }),
          verifyOtp: (input) => sb.auth.verifyOtp(input),
        });

        if (!result.ok) {
          setErrorMsg(translateAuthError(result.errorMessage, result.errorCode || undefined));
          setState('expired');
          return;
        }

        try {
          sessionStorage.setItem(PASSWORD_RECOVERY_FLAG_KEY, '1');
          if (result.email) {
            sessionStorage.setItem(
              PASSWORD_RECOVERY_VERIFIED_KEY,
              JSON.stringify({
                fingerprint: recoveryTokenFingerprint(link.tokenHash),
                email: result.email,
              }),
            );
          }
        } catch {
          // Sem sessionStorage, a sessão recém-criada ainda segura a tela.
        }
        // Token fora da URL (histórico/compartilhamento não vazam o link);
        // a flag + a sessão seguram um eventual reload.
        const url = new URL(window.location.href);
        url.searchParams.delete('token_hash');
        url.searchParams.delete('type');
        window.history.replaceState({}, '', url.toString());

        setAccountEmail(result.email);
        setState('ready');
        return;
      }

      // Fluxo legado (?recovery=1 / hash type=recovery): a sessão de
      // recuperação já foi criada pelo action_link. Mostra de qual conta
      // é a troca; sem sessão, o link expirou.
      const { data } = await sb.auth.getSession();
      if (data.session) {
        setAccountEmail(data.session.user?.email || null);
        setState('ready');
      } else {
        setState('expired');
      }
    })();
  }, []);

  /**
   * Saída sem trocar a senha (cancelar / voltar ao login): encerra só a
   * sessão deste navegador e limpa as flags. Sem isso, a sessão do link
   * persistia e a pessoa "entrava direto" sem saber a senha.
   */
  const leaveToLogin = async () => {
    try {
      sessionStorage.removeItem(PASSWORD_RECOVERY_FLAG_KEY);
      sessionStorage.removeItem(PASSWORD_RECOVERY_VERIFIED_KEY);
    } catch {
      // sessionStorage indisponível: o App também limpa as flags.
    }
    try {
      const sb = getSupabase();
      if (sb) await sb.auth.signOut({ scope: 'local' });
    } catch {
      // Mesmo se o signOut falhar, volta ao login; as flags já saíram.
    }
    if (onCancel) {
      onCancel();
    } else {
      onPasswordUpdated();
    }
  };

  const handleRequestNewLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (requestLoading || cooldown > 0) return;
    if (!isValidEmail(requestEmail)) {
      setRequestError('Informe um e-mail válido.');
      setRequestMsg('');
      return;
    }
    setRequestLoading(true);
    setRequestError('');
    setRequestMsg('');
    const result = await requestPasswordResetLink(normalizeEmail(requestEmail));
    setRequestLoading(false);
    if (result.ok) {
      setRequestMsg(result.message);
      setCooldown(60);
    } else {
      setRequestError(result.message);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setLoading(true);
    setErrorMsg('');

    try {
      const sb = getSupabase();
      if (!sb) throw new Error('Supabase não inicializado');

      const { error } = await sb.auth.updateUser({ password });

      if (error) {
        if (isSessionExpiredAuthError(error.message, error.code)) {
          setState('expired');
        }
        setErrorMsg(translateAuthError(error.message, error.code));
        setLoading(false);
        return;
      }

      // Salvo: entra direto no app, logado na conta recuperada. Nada de
      // signOut aqui — a sessão do verifyOtp já é a da conta certa.
      try {
        sessionStorage.removeItem(PASSWORD_RECOVERY_FLAG_KEY);
        sessionStorage.removeItem(PASSWORD_RECOVERY_VERIFIED_KEY);
      } catch {
        // O App também limpa as flags ao concluir.
      }
      setState('success');
      setTimeout(() => {
        onPasswordUpdated();
      }, 1200);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '';
      setErrorMsg(translateAuthError(message));
      setLoading(false);
    }
  };

  const renderRule = (ok: boolean, label: string) => (
    <li
      key={label}
      className={`flex items-center gap-2 text-xs font-bold ${ok ? 'text-emerald-400' : 'text-slate-500'}`}
    >
      {ok ? <Check size={14} /> : <X size={14} />}
      {label}
    </li>
  );

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 relative overflow-hidden font-sans">
      <div className="absolute inset-0 pointer-events-none z-0">
        <div className="absolute top-[10%] left-[20%] w-[40%] h-[40%] bg-ministral-500/10 blur-[150px] animate-pulse"></div>
        <div className="absolute bottom-[10%] right-[20%] w-[30%] h-[30%] bg-violet-600/10 blur-[120px] animate-pulse"></div>
      </div>

      <div className="w-full max-w-[420px] relative z-10">
        <div className="text-center mb-10 flex flex-col items-center">
          <div className="w-24 h-24 flex items-center justify-center overflow-hidden mb-6">
            <img src={getSystemLogo('dark')} alt="Logo" className="w-full h-full object-contain" />
          </div>
          <h3 className="text-xs font-black text-ministral-gold uppercase tracking-[0.3em] mb-3">Recuperação</h3>
          <h1 className="text-4xl font-black text-white tracking-tighter">
            Nova Senha
          </h1>
        </div>

        <div className="bg-slate-900/80 border border-white/5 rounded-[2.5rem] p-8 sm:p-10 shadow-2xl relative overflow-hidden">
          {state === 'success' ? (
            <div className="flex flex-col items-center justify-center text-center space-y-4 animate-fade-in py-8">
              <div className="w-16 h-16 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-400 mb-2">
                <Key size={32} />
              </div>
              <h2 className="text-xl font-bold text-white">Senha atualizada!</h2>
              <p className="text-slate-400 text-sm">Sua senha foi redefinida com sucesso. Entrando no Ministral...</p>
            </div>
          ) : state === 'validating' ? (
            <div className="flex flex-col items-center justify-center text-center space-y-4 py-8">
              <Loader2 size={28} className="animate-spin text-ministral-500" />
              <p className="text-slate-400 text-sm">Validando seu link de recuperação...</p>
            </div>
          ) : state === 'expired' ? (
            <div className="space-y-6">
              <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-bold text-center leading-relaxed">
                {errorMsg || 'Este link de recuperação expirou ou já foi usado.'}
              </div>
              <form onSubmit={handleRequestNewLink} className="space-y-4">
                <div className="space-y-2">
                  <label htmlFor="request-new-link-email" className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">E-mail da conta</label>
                  <div className="relative group">
                    <Mail size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-600 group-focus-within:text-secondary transition-colors" />
                    <input
                      id="request-new-link-email"
                      type="email"
                      value={requestEmail}
                      onChange={e => setRequestEmail(e.target.value)}
                      placeholder="seu@email.com"
                      autoComplete="email"
                      className="w-full bg-slate-950 border border-white/5 focus:border-secondary/50 focus:ring-2 focus:ring-secondary/20 text-white rounded-2xl py-4 pl-12 pr-4 outline-none transition-all placeholder:text-slate-700 text-sm font-bold"
                      disabled={requestLoading}
                    />
                  </div>
                </div>
                {requestMsg && <div role="status" className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-bold text-center leading-relaxed">{requestMsg}</div>}
                {requestError && <div role="alert" aria-live="assertive" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-bold text-center leading-relaxed">{requestError}</div>}
                <button
                  type="submit"
                  disabled={requestLoading || cooldown > 0}
                  className="w-full bg-ministral-500 hover:bg-ministral-600 text-white font-black py-4 rounded-2xl shadow-xl shadow-ministral-500/20 transition-all active:scale-95 flex items-center justify-center gap-3 uppercase tracking-widest text-xs disabled:opacity-50 border-b-4 border-secondary/30"
                >
                  {requestLoading ? <Loader2 size={20} className="animate-spin" /> : cooldown > 0 ? `Reenviar link em ${cooldown}s` : <>Enviar novo link <ArrowRight size={18} /></>}
                </button>
              </form>
              <button
                type="button"
                onClick={leaveToLogin}
                className="w-full py-2 text-xs font-black text-slate-500 hover:text-white uppercase tracking-widest transition-colors"
              >
                Voltar ao login
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              {accountEmail && (
                <p className="text-center text-sm text-slate-400">
                  Nova senha para <span className="font-bold text-white">{accountEmail}</span>
                </p>
              )}
              <div className="space-y-2">
                <label htmlFor="new-password" className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Nova Senha</label>
                <div className="relative group">
                  <Lock size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-600 group-focus-within:text-secondary transition-colors" />
                  <input
                    id="new-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="new-password"
                    className="w-full bg-slate-950 border border-white/5 focus:border-secondary/50 focus:ring-2 focus:ring-secondary/20 text-white rounded-2xl py-4 pl-12 pr-12 outline-none transition-all placeholder:text-slate-700 text-sm font-bold"
                    disabled={loading}
                  />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-600 hover:text-white">
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <ul className="space-y-1.5 ml-1" aria-live="polite">
                {PASSWORD_POLICY_RULES.map((rule) => renderRule(policy[rule.key], rule.label))}
              </ul>

              <div className="space-y-2">
                <label htmlFor="confirm-new-password" className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Confirmar Nova Senha</label>
                <div className="relative group">
                  <Lock size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-600 group-focus-within:text-secondary transition-colors" />
                  <input
                    id="confirm-new-password"
                    type={showPassword ? "text" : "password"}
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="new-password"
                    className="w-full bg-slate-950 border border-white/5 focus:border-secondary/50 focus:ring-2 focus:ring-secondary/20 text-white rounded-2xl py-4 pl-12 pr-12 outline-none transition-all placeholder:text-slate-700 text-sm font-bold"
                    disabled={loading}
                  />
                </div>
                {confirmPassword.length > 0 && (
                  <ul className="ml-1">
                    {renderRule(passwordsMatch, passwordsMatch ? 'As senhas coincidem' : 'As senhas não coincidem')}
                  </ul>
                )}
              </div>

              {errorMsg && <div role="alert" aria-live="assertive" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-bold animate-slide-up text-center">{errorMsg}</div>}

              <div className="flex flex-col gap-3">
                <button
                  type="submit"
                  disabled={!canSubmit}
                  className="w-full bg-ministral-500 hover:bg-ministral-600 text-white font-black py-4 rounded-2xl shadow-xl shadow-ministral-500/20 transition-all active:scale-95 flex items-center justify-center gap-3 uppercase tracking-widest text-xs disabled:opacity-50 border-b-4 border-secondary/30"
                >
                  {loading ? <Loader2 size={20} className="animate-spin" /> : "Salvar nova senha e entrar"}
                </button>
                <button
                  type="button"
                  onClick={leaveToLogin}
                  disabled={loading}
                  className="w-full py-2 text-xs font-black text-slate-500 hover:text-white uppercase tracking-widest transition-colors disabled:opacity-50"
                >
                  Cancelar e voltar ao login
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
