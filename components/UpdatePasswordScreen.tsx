import React, { useEffect, useState } from 'react';
import { Lock, Eye, EyeOff, Loader2, Key, Check, X } from 'lucide-react';
import { getSupabase } from '../services/supabase/client';
import { getSystemLogo } from '../utils/branding';
import {
  PASSWORD_POLICY_RULES,
  PASSWORD_RECOVERY_FLAG_KEY,
  checkPasswordPolicy,
  isSessionExpiredAuthError,
  translateAuthError,
} from '../utils/passwordRecovery';

interface UpdatePasswordScreenProps {
  /** Senha trocada (já com signOut feito): volta para a tela de login. */
  onPasswordUpdated: () => void;
  /** Cancelou ou a sessão de recuperação expirou: volta para a tela de login. */
  onCancel?: () => void;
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
  const [success, setSuccess] = useState(false);
  // null = ainda conferindo; false = sem sessão de recuperação (link expirado)
  const [hasSession, setHasSession] = useState<boolean | null>(null);

  const policy = checkPasswordPolicy(password);
  const passwordsMatch = password.length > 0 && password === confirmPassword;
  const canSubmit = policy.isValid && passwordsMatch && hasSession === true && !loading;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const sb = getSupabase();
        if (!sb) {
          if (!cancelled) setHasSession(false);
          return;
        }
        const { data } = await sb.auth.getSession();
        if (!cancelled) setHasSession(Boolean(data.session));
      } catch {
        if (!cancelled) setHasSession(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Saída sem trocar a senha (cancelar / pedir novo link): encerra a sessão
   * de recuperação e limpa a flag. Sem o signOut, a sessão persistia e a
   * pessoa "entrava direto" sem saber a senha — e ficava trancada fora
   * quando a sessão caía.
   */
  const leaveToLogin = async () => {
    try {
      sessionStorage.removeItem(PASSWORD_RECOVERY_FLAG_KEY);
    } catch {
      // sessionStorage indisponível: o App também limpa a flag.
    }
    try {
      const sb = getSupabase();
      if (sb) await sb.auth.signOut();
    } catch {
      // Mesmo se o signOut falhar, volta ao login; a flag já foi limpa.
    }
    if (onCancel) {
      onCancel();
    } else {
      onPasswordUpdated();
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
          setHasSession(false);
        }
        setErrorMsg(translateAuthError(error.message, error.code));
        setLoading(false);
        return;
      }

      setSuccess(true);
      // Encerra a sessão de recuperação para a pessoa entrar já com a senha
      // nova: prova imediata de que a senha funciona e nada de sessão
      // "emprestada" do link continuando aberta.
      try {
        sessionStorage.removeItem(PASSWORD_RECOVERY_FLAG_KEY);
      } catch {
        // idem leaveToLogin
      }
      try {
        await sb.auth.signOut();
      } catch {
        // A senha já foi trocada; segue para o login mesmo assim.
      }
      setTimeout(() => {
        onPasswordUpdated();
      }, 1600);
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
          {success ? (
            <div className="flex flex-col items-center justify-center text-center space-y-4 animate-fade-in py-8">
              <div className="w-16 h-16 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-400 mb-2">
                <Key size={32} />
              </div>
              <h2 className="text-xl font-bold text-white">Senha atualizada!</h2>
              <p className="text-slate-400 text-sm">Sua senha foi redefinida com sucesso. Entre novamente com a nova senha.</p>
            </div>
          ) : hasSession === null ? (
            <div className="flex flex-col items-center justify-center text-center space-y-4 py-8">
              <Loader2 size={28} className="animate-spin text-ministral-500" />
              <p className="text-slate-400 text-sm">Conferindo seu link de recuperação...</p>
            </div>
          ) : hasSession === false ? (
            <div className="space-y-6">
              <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-bold text-center leading-relaxed">
                Este link de recuperação expirou ou já foi usado. Peça um novo link
                em &quot;Esqueci minha senha&quot; na tela de login.
              </div>
              <button
                type="button"
                onClick={leaveToLogin}
                className="w-full bg-ministral-500 hover:bg-ministral-600 text-white font-black py-4 rounded-2xl shadow-xl shadow-ministral-500/20 transition-all active:scale-95 flex items-center justify-center gap-3 uppercase tracking-widest text-xs disabled:opacity-50 border-b-4 border-secondary/30"
              >
                Pedir um novo link
              </button>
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
                  {loading ? <Loader2 size={20} className="animate-spin" /> : "Atualizar Senha"}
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
