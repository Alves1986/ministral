import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  calculateNewOrgTrialEndsAt,
  getDaysRemainingInTrial,
  isTrialExpired,
  PLAN_LIMITS,
  getPlanType,
  getPlanLimits,
  DEFAULT_TRIAL_MONTHS,
  DEFAULT_NEW_ORG_PLAN,
} from '../utils/planPolicy';
import { registerNewOrganization } from '../services/supabase/auth';
import * as clientModule from '../services/supabase/client';

vi.mock('../services/supabase/client', () => ({
  getSupabase: vi.fn(),
}));

describe('Nova Organização - 3 Meses Free no Plano Enterprise', () => {
  describe('Regras de Política e Duração (planPolicy)', () => {
    it('deve definir o plano padrão de novas organizações como enterprise por 3 meses', () => {
      expect(DEFAULT_NEW_ORG_PLAN).toBe('enterprise');
      expect(DEFAULT_TRIAL_MONTHS).toBe(3);
    });

    it('deve calcular a data de término do trial para exatamente 3 meses no futuro', () => {
      const baseDate = new Date('2026-11-24T12:00:00Z');
      const trialEndsAt = calculateNewOrgTrialEndsAt(baseDate);

      // 2026-11-24 + 3 meses = 2027-02-24
      expect(trialEndsAt.getUTCFullYear()).toBe(2027);
      expect(trialEndsAt.getUTCMonth()).toBe(1); // Fevereiro é índice 1
      expect(trialEndsAt.getUTCDate()).toBe(24);
    });

    it('deve calcular os dias restantes corretamente durante o período de 3 meses', () => {
      const baseDate = new Date('2026-11-24T00:00:00Z');
      const trialEnd = calculateNewOrgTrialEndsAt(baseDate);

      const daysLeft = getDaysRemainingInTrial(trialEnd.toISOString(), baseDate);
      expect(daysLeft).toBeGreaterThanOrEqual(89);
      expect(daysLeft).toBeLessThanOrEqual(92);
    });

    it('deve identificar trial ativo vs expirado', () => {
      const now = new Date('2026-11-24T12:00:00Z');
      const futureDate = new Date('2027-02-24T12:00:00Z').toISOString();
      const pastDate = new Date('2026-10-01T12:00:00Z').toISOString();

      expect(isTrialExpired(futureDate, now)).toBe(false);
      expect(isTrialExpired(pastDate, now)).toBe(true);
    });

    it('deve garantir que o plano enterprise possui limites irrestritos', () => {
      const limits = getPlanLimits('enterprise');
      expect(limits.ministries).toBe(Infinity);
      expect(limits.membersPerMinistry).toBe(Infinity);
      expect(limits.aiWeeklyLimit).toBe(Infinity);
      expect(limits.aiAllowedModels).toBe('all');
    });
  });

  describe('Fluxo de Cadastro (registerNewOrganization)', () => {
    let mockSupabase: any;
    let updatedPayload: any = null;
    let rpcArgs: any = null;

    beforeEach(() => {
      vi.restoreAllMocks();
      updatedPayload = null;
      rpcArgs = null;

      mockSupabase = {
        auth: {
          signUp: vi.fn().mockResolvedValue({
            data: { user: { id: 'user-new-org-123' } },
            error: null,
          }),
          signOut: vi.fn().mockResolvedValue({ error: null }),
        },
        rpc: vi.fn().mockImplementation((fnName: string, args: any) => {
          if (fnName === 'setup_new_tenant') {
            rpcArgs = args;
            return Promise.resolve({ error: null, data: null });
          }
          return Promise.resolve({ error: null, data: null });
        }),
        from: vi.fn().mockImplementation((table: string) => {
          const chain: any = {};
          chain.select = vi.fn().mockReturnValue(chain);
          chain.or = vi.fn().mockReturnValue(Promise.resolve({ data: [], error: null }));
          chain.eq = vi.fn().mockImplementation((field: string, val: string) => {
            if (table === 'profiles') {
              return {
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: 'user-new-org-123',
                    ministry_id: 'min-abc-123',
                    organization_id: 'org-enterprise-trial-123',
                  },
                  error: null,
                }),
              };
            }
            if (table === 'organizations') {
              return Promise.resolve({ error: null, data: null });
            }
            return Promise.resolve({ error: null, data: null });
          });
          chain.update = vi.fn().mockImplementation((payload: any) => {
            if (table === 'organizations') {
              updatedPayload = payload;
            }
            return chain;
          });
          return chain;
        }),
      };

      vi.spyOn(clientModule, 'getSupabase').mockReturnValue(mockSupabase);
    });

    it('deve registrar nova organização e configurá-la no plano enterprise por 3 meses grátis', async () => {
      const result = await registerNewOrganization({
        name: 'Pastor João',
        email: 'pastor@igrejaexemplo.com',
        password: 'senhaSegura123',
        whatsapp: '11999998888',
        churchName: 'Igreja Exemplo',
        slug: 'igreja-exemplo',
        ministryName: 'Louvor e Adoração',
      });

      expect(result.success).toBe(true);
      expect(mockSupabase.rpc).toHaveBeenCalledWith(
        'setup_new_tenant',
        expect.objectContaining({
          p_user_id: 'user-new-org-123',
          p_church_name: 'Igreja Exemplo',
        })
      );

      // Verifica se a tabela organizations foi atualizada para o plano enterprise com 3 meses de trial
      expect(updatedPayload).not.toBeNull();
      expect(updatedPayload.plan_type).toBe('enterprise');
      expect(updatedPayload.billing_status).toBe('trial');
      expect(updatedPayload.ai_enabled).toBe(true);
      expect(updatedPayload.ai_tier).toBe('enterprise');
      expect(updatedPayload.ai_weekly_limit).toBe(999999);
      expect(updatedPayload.ai_allowed_models).toBe('all');
      expect(updatedPayload.trial_ends_at).toBeDefined();

      const trialEndsDate = new Date(updatedPayload.trial_ends_at);
      const now = new Date();
      // O trial_ends_at deve estar aproximadamente 3 meses no futuro (pelo menos 85 dias)
      const diffDays = Math.round((trialEndsDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      expect(diffDays).toBeGreaterThanOrEqual(85);
      expect(diffDays).toBeLessThanOrEqual(95);
    });
  });
});
