import React from 'react';
import { Crown, X, ExternalLink, Loader2 } from 'lucide-react';
import { useSession } from '../context/SessionContext';
import { getSupabase } from '../services/supabase/client';
import { useToast } from './Toast';

interface TrialBannerProps {
  onDismiss?: () => void;
}

export const TrialBanner: React.FC<TrialBannerProps> = ({ onDismiss }) => {
  const { user } = useSession();
  const { addToast } = useToast();
  const [loadingCheckout, setLoadingCheckout] = React.useState(false);

  const daysLeft = user?.trialDaysLeft ?? null;
  const isInEnterpriseTrial = user?.isInEnterpriseTrial ?? false;

  if (!isInEnterpriseTrial || daysLeft === null || daysLeft <= 0) {
    return null;
  }

  const handleUpgrade = async () => {
    const sb = getSupabase();
    if (!sb || !user?.organizationId) return;

    try {
      setLoadingCheckout(true);
      const { data: { session } } = await sb.auth.getSession();
      
      const res = await sb.functions.invoke('asaas-create-checkout', {
        body: {
          orgId: user.organizationId,
          planType: 'enterprise',
          userEmail: session?.user?.email || '',
          customerName: user.name || 'Organização'
        }
      });

      if (res.error) {
        throw new Error(res.error.message || 'Failed to create checkout session');
      }

      if (res.data?.url) {
        window.location.href = res.data.url;
      }
    } catch (err: any) {
      console.error(err);
      addToast('Erro ao redirecionar para o pagamento: ' + err.message, 'error');
    } finally {
      setLoadingCheckout(false);
    }
  };

  const handleDismiss = () => {
    if (onDismiss) onDismiss();
    localStorage.setItem(`trial_banner_dismissed_${user?.organizationId}`, Date.now().toString());
  };

  const wasDismissed = localStorage.getItem(`trial_banner_dismissed_${user?.organizationId}`);

  if (wasDismissed) return null;

  const getUrgencyColor = (days: number) => {
    if (days <= 7) return 'bg-red-50 dark:bg-red-900/30 border-red-200 dark:border-red-800/50 text-red-700 dark:text-red-300';
    if (days <= 30) return 'bg-amber-50 dark:bg-amber-900/30 border-amber-200 dark:border-amber-800/50 text-amber-700 dark:text-amber-300';
    return 'bg-ministral-gold/10 dark:bg-ministral-gold/20 border-ministral-gold/30 text-ministral-gold dark:text-ministral-gold';
  };

  const getUrgencyText = (days: number) => {
    if (days <= 7) return 'Urgente: ';
    if (days <= 30) return 'Atenção: ';
    return '';
  };

  const urgencyClass = getUrgencyColor(daysLeft);
  const urgencyText = getUrgencyText(daysLeft);

  return (
    <div className={`w-full ${urgencyClass} border rounded-xl p-4 mb-6 transition-all duration-300`} role="alert">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 w-10 h-10 rounded-lg bg-gradient-to-br from-ministral-gold to-amber-500 flex items-center justify-center">
            <Crown className="text-slate-950" size={20} />
          </div>
          <div>
            <p className="font-bold text-base">
              {urgencyText}Seu Plano Enterprise Gratuito termina em <span className="underline">{daysLeft} {daysLeft === 1 ? 'dia' : 'dias'}</span>
            </p>
            <p className="text-sm opacity-80 mt-0.5">
              Após o período, sua organização será bloqueada. Ative a assinatura mensal (R$ 99/mês via Asaas) para continuar com acesso ilimitado.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 flex-shrink-0">
          <button
            onClick={handleUpgrade}
            disabled={loadingCheckout}
            className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white font-bold py-2.5 px-5 rounded-lg shadow-lg hover:shadow-xl transition-all active:scale-[0.98] disabled:opacity-50 flex items-center gap-2 whitespace-nowrap"
          >
            {loadingCheckout ? (
              <>
                <Loader2 className="animate-spin" size={18} />
                Redirecionando...
              </>
            ) : (
              <>
                <ExternalLink size={18} />
                Ativar Enterprise (R$ 99/mês)
              </>
            )}
          </button>
          <button
            onClick={handleDismiss}
            className="p-2 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 transition-colors text-current opacity-60 hover:opacity-100"
            aria-label="Dispensar aviso"
          >
            <X size={18} />
          </button>
        </div>
      </div>
      <div className="mt-3 w-full bg-black/10 dark:bg-white/10 rounded-full h-2 overflow-hidden">
        <div
          className="bg-gradient-to-r from-ministral-gold to-amber-500 h-2 rounded-full transition-all duration-500"
          style={{ width: `${Math.max(0, Math.min(100, ((90 - daysLeft) / 90) * 100))}%` }}
        ></div>
      </div>
      <p className="mt-2 text-xs opacity-70 text-center">
        Progresso do período de 90 dias • Pagamento seguro via Asaas (PIX, Boleto, Cartão) • Não armazenamos dados de cartão
      </p>
    </div>
  );
};

export default TrialBanner;