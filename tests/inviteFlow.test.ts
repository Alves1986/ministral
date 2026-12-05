import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  validateInviteToken,
  registerWithInvite,
  acceptInviteForAuthenticatedUser,
  processGoogleInviteAfterRedirect,
  formatInviteWhatsapp,
  isValidInviteWhatsapp,
} from '../services/supabase/auth';
import { fetchMinistryMembers } from '../services/supabase/misc';
import * as clientModule from '../services/supabase/client';

vi.mock('../services/supabase/client', () => ({
  getSupabase: vi.fn(),
  getSupabaseAnonHeaders: vi.fn(() => ({
    apikey: 'test-anon-key',
    Authorization: 'Bearer test-anon-key',
  })),
}));

describe('Fluxo de Convite de Membros (Link ?invite=)', () => {
  let mockSupabase: any;

  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();

    mockSupabase = {
      functions: {
        invoke: vi.fn(),
      },
      rpc: vi.fn(),
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
        getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
        signInWithPassword: vi.fn().mockResolvedValue({ data: { session: {} }, error: null }),
      },
      from: vi.fn().mockImplementation(() => {
        const chain: any = {};
        chain.select = vi.fn().mockReturnValue(chain);
        chain.or = vi.fn().mockResolvedValue({ data: [], error: null });
        chain.eq = vi.fn().mockReturnValue(chain);
        chain.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
        chain.update = vi.fn().mockReturnValue(chain);
        chain.insert = vi.fn().mockResolvedValue({ data: null, error: null });
        return chain;
      }),
    };

    vi.spyOn(clientModule, 'getSupabase').mockReturnValue(mockSupabase);
  });

  describe('validateInviteToken', () => {
    it('deve validar o convite via Edge Function validate-invite e retornar funções do ministério mesmo quando RPC está bloqueada (401)', async () => {
      mockSupabase.rpc.mockResolvedValue({
        data: null,
        error: { code: '42501', message: 'permission denied for function validate_invite' },
      });

      mockSupabase.functions.invoke.mockResolvedValue({
        data: {
          valid: true,
          data: {
            token: '336617ef-3aad-4014-98c3-40c808965d3e',
            organization_id: 'org-123',
            organization_name: 'Igreja Central',
            ministry_id: 'min-456',
            ministry_name: 'Louvor',
            ministry_functions: ['Vocal', 'Teclado', '__vocal_count:4'],
          },
        },
        error: null,
      });

      const res = await validateInviteToken('336617ef-3aad-4014-98c3-40c808965d3e');

      expect(res.valid).toBe(true);
      expect(res.data).toEqual({
        token: '336617ef-3aad-4014-98c3-40c808965d3e',
        orgId: 'org-123',
        organizationName: 'Igreja Central',
        ministryId: 'min-456',
        ministryName: 'Louvor',
        ministry_functions: ['Vocal', 'Teclado', '__vocal_count:4'],
      });
    });

    it('deve usar fallback para RPC validate_invite caso a Edge Function retorne erro de transporte', async () => {
      mockSupabase.functions.invoke.mockResolvedValue({
        data: null,
        error: new Error('FunctionsFetchError'),
      });

      mockSupabase.rpc.mockResolvedValue({
        data: {
          organization_id: 'org-123',
          ministry_id: 'min-456',
          ministry_name: 'Mídia',
          roles: ['Projeção', 'Som'],
        },
        error: null,
      });

      const res = await validateInviteToken('token-fallback-rpc');

      expect(res.valid).toBe(true);
      expect(res.data?.ministryName).toBe('Mídia');
      expect(res.data?.ministry_functions).toEqual(['Projeção', 'Som']);
    });

    it('deve retornar valid=false com mensagem clara quando o convite já foi usado ou expirou', async () => {
      mockSupabase.functions.invoke.mockResolvedValue({
        data: {
          valid: false,
          message: 'Convite já utilizado ou expirado.',
        },
        error: null,
      });

      const res = await validateInviteToken('token-expirado');
      expect(res.valid).toBe(false);
      expect(res.message).toBe('Convite já utilizado ou expirado.');
      expect((res as any).isNetworkError).toBeFalsy();
    });
  });

  describe('registerWithInvite e Aceite Autenticado (Login / Google OAuth)', () => {
    it('deve registrar novo membro via accept-invite e autenticar automaticamente', async () => {
      mockSupabase.functions.invoke.mockResolvedValue({
        data: { success: true, data: { user_id: 'new-user-1' } },
        error: null,
      });

      const res = await registerWithInvite('token-valido', {
        name: 'Maria Silva',
        email: 'maria@igreja.com',
        password: 'senha123',
        whatsapp: '(11) 98888-7777',
        birthDate: '1995-05-10',
        roles: ['Vocal'],
      });

      expect(res.success).toBe(true);
      expect(mockSupabase.functions.invoke).toHaveBeenCalledWith(
        'accept-invite',
        expect.objectContaining({
          body: expect.objectContaining({
            token: 'token-valido',
            email: 'maria@igreja.com',
            functions: ['Vocal'],
          }),
        })
      );
      expect(mockSupabase.auth.signInWithPassword).toHaveBeenCalledWith({
        email: 'maria@igreja.com',
        password: 'senha123',
      });
    });

    it('deve aceitar convite para usuário já autenticado (Google OAuth ou conta existente) via accept-invite server-side', async () => {
      mockSupabase.auth.getSession.mockResolvedValue({
        data: {
          session: {
            access_token: 'valid-user-jwt-token',
            user: { id: 'google-user-1', email: 'google@igreja.com', user_metadata: { full_name: 'Pedro Google' } },
          },
        },
        error: null,
      });

      mockSupabase.functions.invoke.mockResolvedValue({
        data: {
          success: true,
          data: {
            user_id: 'google-user-1',
            organization_id: 'org-123',
            ministry_id: 'min-456',
          },
        },
        error: null,
      });

      localStorage.setItem('pending_invite_token', 'token-google-123');
      localStorage.setItem('pending_invite_roles', JSON.stringify(['Guitarra']));

      const res = await processGoogleInviteAfterRedirect();

      expect(res.success).toBe(true);
      expect(mockSupabase.functions.invoke).toHaveBeenCalledWith(
        'accept-invite',
        expect.objectContaining({
          body: expect.objectContaining({
            mode: 'authenticated',
            token: 'token-google-123',
            accessToken: 'valid-user-jwt-token',
            functions: ['Guitarra'],
          }),
        })
      );
      expect(localStorage.getItem('pending_invite_token')).toBeNull();
      expect(localStorage.getItem('pending_invite_roles')).toBeNull();
    });

    it('deve permitir aceite direto de convite por usuário existente após login (acceptInviteForAuthenticatedUser)', async () => {
      mockSupabase.auth.getSession.mockResolvedValue({
        data: {
          session: {
            access_token: 'existing-user-jwt',
            user: { id: 'existing-1', email: 'existente@igreja.com' },
          },
        },
        error: null,
      });

      mockSupabase.functions.invoke.mockResolvedValue({
        data: { success: true, data: { user_id: 'existing-1' } },
        error: null,
      });

      const res = await acceptInviteForAuthenticatedUser('token-existente', ['Bateria']);
      expect(res.success).toBe(true);
      expect(mockSupabase.functions.invoke).toHaveBeenCalledWith(
        'accept-invite',
        expect.objectContaining({
          body: expect.objectContaining({
            mode: 'authenticated',
            token: 'token-existente',
            accessToken: 'existing-user-jwt',
            functions: ['Bateria'],
          }),
        })
      );
    });
  });

  describe('Formatação e Validação de WhatsApp no Convite', () => {
    it('deve formatar e aceitar números de 10 e 11 dígitos corretamente', () => {
      const tenDigits = formatInviteWhatsapp('1134567890');
      const elevenDigits = formatInviteWhatsapp('11987654321');

      expect(tenDigits).toBe('(11) 3456-7890');
      expect(elevenDigits).toBe('(11) 98765-4321');
      expect(isValidInviteWhatsapp(tenDigits)).toBe(true);
      expect(isValidInviteWhatsapp(elevenDigits)).toBe(true);
      expect(isValidInviteWhatsapp('(11) 987')).toBe(false);
    });
  });

  describe('Garantia de vínculo em ministry_members e Reconciliação de Órfãos', () => {
    it('registerWithInvite deve garantir vínculo em ministry_members (sem depender de coluna organization_id) após signIn caso a Edge Function legada não tenha inserido', async () => {
      let insertedMemberPayload: any = null;

      mockSupabase.functions.invoke.mockResolvedValue({
        data: { success: true, data: { user_id: 'pedro-id-123' } },
        error: null,
      });

      mockSupabase.auth.signInWithPassword.mockResolvedValue({
        data: { user: { id: 'pedro-id-123' }, session: { access_token: 'jwt' } },
        error: null,
      });

      mockSupabase.auth.getUser.mockResolvedValue({
        data: { user: { id: 'pedro-id-123' } },
        error: null,
      });

      mockSupabase.from.mockImplementation((table: string) => {
        const chain: any = {};
        chain.select = vi.fn().mockReturnValue(chain);
        chain.eq = vi.fn().mockReturnValue(chain);
        chain.maybeSingle = vi.fn().mockImplementation(() => {
          if (table === 'profiles') {
            return Promise.resolve({
              data: { id: 'pedro-id-123', ministry_id: 'min-louvor', organization_id: 'org-1' },
              error: null,
            });
          }
          // Simula que accept-invite legada falhou ao inserir em ministry_members (PGRST204 organization_id)
          if (table === 'ministry_members') {
            return Promise.resolve({ data: null, error: null });
          }
          return Promise.resolve({ data: null, error: null });
        });
        chain.insert = vi.fn().mockImplementation((payload: any) => {
          if (table === 'ministry_members') {
            insertedMemberPayload = payload;
          }
          return Promise.resolve({ data: null, error: null });
        });
        chain.upsert = vi.fn().mockImplementation((payload: any) => {
          if (table === 'ministry_members') {
            insertedMemberPayload = payload;
          }
          return Promise.resolve({ data: null, error: null });
        });
        return chain;
      });

      const res = await registerWithInvite('token-louvor', {
        name: 'Pedro Lucas',
        email: 'pedro@igreja.com',
        password: 'senha123',
        whatsapp: '(42) 99874-0848',
        birthDate: '2007-01-08',
        roles: ['Violão', 'Vocal'],
      });

      expect(res.success).toBe(true);
      expect(insertedMemberPayload).not.toBeNull();
      expect(insertedMemberPayload).toEqual({
        profile_id: 'pedro-id-123',
        ministry_id: 'min-louvor',
        role: 'member',
        functions: ['Violão', 'Vocal'],
      });
      expect(insertedMemberPayload.organization_id).toBeUndefined();
    });

    it('fetchMinistryMembers deve exibir e reconciliar membros presentes em profiles.allowed_ministries mesmo quando ausentes de ministry_members', async () => {
      const upsertedReconciliations: any[] = [];

      mockSupabase.auth.getUser.mockResolvedValue({
        data: { user: { id: 'admin-1' } },
        error: null,
      });

      mockSupabase.from.mockImplementation((table: string) => {
        if (table === 'ministry_members') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockResolvedValue({
                data: [
                  {
                    id: 'mm-1',
                    ministry_id: 'min-louvor',
                    profile_id: 'member-existing',
                    role: 'member',
                    functions: ['Vocal'],
                  },
                ],
                error: null,
              }),
            }),
            upsert: vi.fn().mockImplementation((payload: any) => {
              upsertedReconciliations.push(payload);
              return Promise.resolve({ data: null, error: null });
            }),
          };
        }

        // table === 'profiles'
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation((col: string, val: any) => {
              if (col === 'id' && val === 'admin-1') {
                return {
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { is_admin: true, is_super_admin: false },
                    error: null,
                  }),
                };
              }
              // eq('organization_id', 'org-1').contains('allowed_ministries', ['min-louvor'])
              return {
                contains: vi.fn().mockResolvedValue({
                  data: [
                    {
                      id: 'member-existing',
                      name: 'Ana Vocal',
                      email: 'ana@igreja.com',
                      organization_id: 'org-1',
                      ministry_id: 'min-louvor',
                      allowed_ministries: ['min-louvor'],
                      is_admin: false,
                    },
                    {
                      id: 'pedro-orphan',
                      name: 'Pedro Lucas Ferreira da Silva',
                      email: 'pedrolucasfsilva137@gmail.com',
                      whatsapp: '(42) 99874-0848',
                      birth_date: '2007-01-08',
                      organization_id: 'org-1',
                      ministry_id: 'min-louvor',
                      allowed_ministries: ['min-louvor'],
                      is_admin: false,
                    },
                  ],
                  error: null,
                }),
              };
            }),
            in: vi.fn().mockResolvedValue({
              data: [
                {
                  id: 'member-existing',
                  name: 'Ana Vocal',
                  email: 'ana@igreja.com',
                  organization_id: 'org-1',
                  ministry_id: 'min-louvor',
                  allowed_ministries: ['min-louvor'],
                  is_admin: false,
                },
              ],
              error: null,
            }),
          }),
        };
      });

      const result = await fetchMinistryMembers('min-louvor', 'org-1');

      expect(result.publicList.map((m) => m.name)).toContain('Ana Vocal');
      expect(result.publicList.map((m) => m.name)).toContain('Pedro Lucas Ferreira da Silva');
      expect(upsertedReconciliations.length).toBeGreaterThanOrEqual(1);
    });
  });
});
