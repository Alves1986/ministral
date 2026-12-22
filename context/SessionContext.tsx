import React, { createContext, useContext, useEffect, useState, useRef, ReactNode } from 'react';
// FONTE ÚNICA DE AUTENTICAÇÃO — não criar hooks alternativos de sessão.
import { 
    fetchUserAllowedMinistries, 
    fetchUserMinistryAccess,
    fetchOrganizationDetails,
    updateProfileMinistry
} from '../services/supabaseService';
import { getSupabase, setServiceOrgContext, clearServiceOrgContext } from '../services/supabase/client';
import { useAppStore } from '../store/appStore';
import { User, Organization } from '../types';

type SessionStatus = 
    | 'idle' 
    | 'authenticating' 
    | 'contextualizing' 
    | 'ready' 
    | 'unauthenticated' 
    | 'error'
    | 'locked_inactive'
    | 'locked_billing';

interface SessionContextValue {
    status: SessionStatus;
    user: User | null;
    error: Error | null;
    organization: Organization | null;
    refreshSession: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | undefined>(undefined);

export const useSession = () => {
    const context = useContext(SessionContext);
    if (!context) {
        throw new Error('useSession must be used within a SessionProvider');
    }
    return context;
};

interface SessionProviderProps {
    children: ReactNode;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const SessionProvider: React.FC<SessionProviderProps> = ({ children }) => {
    const [status, setStatus] = useState<SessionStatus>('idle');
    const [user, setUser] = useState<User | null>(null);
    const [organization, setOrganization] = useState<Organization | null>(null);
    const [error, setError] = useState<Error | null>(null);
    
    const userRef = useRef<User | null>(null);
    const isProcessingRef = useRef(false);
    // Troca de conta no mesmo navegador (ex.: link de recuperação aberto com
    // outra sessão viva): a geração invalida o processamento da conta antiga
    // e o pendente garante que a conta nova seja processada em seguida,
    // mesmo se o SIGNED_IN dela chegar no meio do processamento anterior.
    const sessionGenerationRef = useRef(0);
    const pendingSessionUserRef = useRef<any>(null);
    const activeChannelRef = useRef<any>(null);

    const isMountedRef = useRef(false);

    useEffect(() => {
        isMountedRef.current = true;
        return () => { isMountedRef.current = false; };
    }, []);

    const processSession = React.useCallback(async function processSessionInner(sessionUser: any): Promise<void> {
        if (!isMountedRef.current) return;
        if (isProcessingRef.current) {
            pendingSessionUserRef.current = sessionUser;
            return;
        }
        const generationAtStart = sessionGenerationRef.current;
        const isStale = () => sessionGenerationRef.current !== generationAtStart;

        const sb = getSupabase();
        if (!sb) return;

        const isSameUser = userRef.current?.id === sessionUser.id;
        if (!isSameUser) {
            setStatus('contextualizing');
        }

        let channel: any = null;

        try {
            isProcessingRef.current = true;
            
            // --- REALTIME SUBSCRIPTION ---
            if (activeChannelRef.current) {
                activeChannelRef.current.unsubscribe();
                activeChannelRef.current = null;
            }

            channel = sb.channel(`profile-sync-${sessionUser.id}`)
                .on(
                    'postgres_changes',
                    {
                        event: '*',
                        schema: 'public',
                        table: 'profiles',
                        filter: `id=eq.${sessionUser.id}`
                    },
                    (payload: any) => {
                        // Evita logar payload do perfil (contém PII) no console.
                        // Guard: se já autenticado como SA sem org, não reprocessar
                        if (userRef.current?.isSuperAdmin && !userRef.current?.organizationId) return;
                        if (payload.new && payload.new.organization_id) {
                            isProcessingRef.current = false;
                            processSession(sessionUser);
                        }
                    }
                )
                .subscribe();
            
            activeChannelRef.current = channel;

            const fetchProfile = async () => {
                const { data, error } = await sb
                    .from('profiles')
                    .select('*')
                    .eq('id', sessionUser.id)
                    .maybeSingle();
                
                if (error) throw error;
                return data;
            };

            let profile = await fetchProfile();

            if (isStale()) {
                // Outra conta assumiu a sessão durante a leitura (recuperação
                // de senha): não aplicar nada da conta antiga.
                isProcessingRef.current = false;
                return;
            }

            if (!profile) {
                console.warn("[SessionProvider] No profile found for user, waiting for Realtime insert...");
                isProcessingRef.current = false;
                
                setTimeout(() => {
                    if (isMountedRef.current && !userRef.current) {
                        setUser(null);
                        setStatus('unauthenticated');
                        if (channel) channel.unsubscribe();
                    }
                }, 10000);
                return;
            }

            const orgId = profile.organization_id || '';

            // ─── BYPASS SUPER ADMIN SEM ORG ─────────────────────────────────────────────
            // Conta contato.ministral@gmail.com: is_super_admin=true, organization_id=NULL.
            // Não precisa de org para funcionar — acessa apenas o SuperAdminDashboard.
            if (!orgId && profile.is_super_admin) {
                if (activeChannelRef.current) {
                    activeChannelRef.current.unsubscribe();
                    activeChannelRef.current = null;
                }
                const saUser: User = {
                    id: profile.id,
                    name: profile.name || 'Super Admin',
                    email: profile.email || sessionUser.email,
                    access_role: 'admin',
                    isSuperAdmin: true,
                    isOrgAdmin: false,
                    isPro: false,
                    isEnterprise: false,
                    organizationId: '',
                    ministryId: '',
                    allowedMinistries: [],
                    ministry_functions: [],
                    avatar_url: profile.avatar_url,
                    whatsapp: profile.whatsapp,
                    birthDate: profile.birth_date,
                };
                if (isMountedRef.current) {
                    setUser(saUser);
                    setOrganization(null);
                    setStatus('ready');
                }
                isProcessingRef.current = false;
                return;
            }
            // ────────────────────────────────────────────────────────────────────────────

            if (!orgId) {
                isProcessingRef.current = false;
                
                // Verifica se há um convite pendente (cadastro via Google OAuth ou link ?invite= em andamento)
                const urlInviteToken = typeof window !== 'undefined'
                    ? new URLSearchParams(window.location.search).get('invite')
                    : null;
                const hasPendingInvite = localStorage.getItem('pending_invite_token') || urlInviteToken;
                
                if (hasPendingInvite) {
                    console.log("[SessionProvider] Conta sem org, mas convite pendente detectado. Aguardando processamento...");
                    // Não faz logout — o InviteScreen/App.tsx vai processar o convite
                    // e atualizar o profile.organization_id via Realtime
                    // Timeout de segurança: se após 30s o perfil ainda não tem org, fazer logout
                    setTimeout(async () => {
                        if (!isMountedRef.current) return;
                        const freshProfile = await sb
                            .from('profiles')
                            .select('organization_id')
                            .eq('id', sessionUser.id)
                            .maybeSingle();
                        if (!freshProfile?.data?.organization_id && isMountedRef.current) {
                            console.warn("[SessionProvider] Timeout: convite pendente não foi processado. Efetuando logout.");
                            localStorage.removeItem('pending_invite_token');
                            localStorage.removeItem('pending_invite_roles');
                            sb.auth.signOut().catch(console.error);
                            setUser(null);
                            setStatus('unauthenticated');
                            if (channel) channel.unsubscribe();
                        }
                    }, 30000);
                    return;
                }
                
                console.warn("[SessionProvider] Conta sem organização vinculada. Efetuando logout.");
                sb.auth.signOut().catch(console.error);
                if (isMountedRef.current) {
                    setUser(null);
                    setStatus('unauthenticated');
                }
                if (channel) channel.unsubscribe();
                return;
            }

            if (orgId && activeChannelRef.current) {
                activeChannelRef.current.unsubscribe();
                channel = sb.channel(`sync-org-profile-${sessionUser.id}`)
                    .on(
                        'postgres_changes',
                        { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${sessionUser.id}` },
                        (payload: any) => {
                            console.log("[SessionProvider] Realtime profile update:", payload);
                            isProcessingRef.current = false;
                            processSession(sessionUser);
                        }
                    )
                    .on(
                        'postgres_changes',
                        { event: '*', schema: 'public', table: 'organizations', filter: `id=eq.${orgId}` },
                        (payload: any) => {
                            isProcessingRef.current = false;
                            processSession(sessionUser);
                        }
                    )
                    .subscribe();
                activeChannelRef.current = channel;
            }

            setServiceOrgContext(orgId);

            let orgDetails: Organization | null = null;
            let allowedMinistries: string[] = [];

            // Adivinhar activeMinistry para paralelizar (prioriza o store ativo em memória)
            const storeMid = useAppStore.getState().ministryId;
            let guessedMinistry = '';
            if (storeMid && UUID_REGEX.test(storeMid)) {
                guessedMinistry = storeMid;
            } else if (profile.ministry_id && UUID_REGEX.test(profile.ministry_id)) {
                guessedMinistry = profile.ministry_id;
            } else {
                const localStored = localStorage.getItem('ministry_id');
                if (localStored && UUID_REGEX.test(localStored)) {
                    guessedMinistry = localStored;
                }
            }

            const [details, ministries, guessedAccess] = await Promise.all([
                fetchOrganizationDetails(orgId),
                fetchUserAllowedMinistries(profile.id, orgId),
                guessedMinistry ? fetchUserMinistryAccess(profile.id, guessedMinistry, orgId).catch((e) => {
                    console.error("Guessed access fetch failed:", e);
                    return null;
                }) : Promise.resolve(null)
            ]);
            
            orgDetails = details;
            allowedMinistries = ministries;
            setOrganization(orgDetails);

            if (orgDetails) {
                if (orgDetails.active === false) {
                    if (isMountedRef.current) {
                        setUser({
                            id: profile.id,
                            name: profile.name,
                            email: profile.email,
                            access_role: 'member',
                            organizationId: orgId
                        } as User);
                        setStatus('locked_inactive');
                    }
                    isProcessingRef.current = false;
                    return;
                }

                if (!profile.is_super_admin) {
                    const hasActiveSubscription = !!orgDetails.stripe_customer_id || !!orgDetails.asaas_customer_id || !!orgDetails.asaas_subscription_id;
                    const isTrial = orgDetails.plan_type === 'trial' || orgDetails.billing_status === 'trial' || orgDetails.billing_status === 'trialing' || (!hasActiveSubscription && !!orgDetails.trial_ends_at);
                    const trialExpired = isTrial && !hasActiveSubscription && orgDetails.trial_ends_at && new Date() > new Date(orgDetails.trial_ends_at);
                    const isLocked = orgDetails.access_locked;
                    const badStatus = orgDetails.billing_status && !['active', 'trial', 'trialing'].includes(orgDetails.billing_status);
                    
                    const isPastDue = orgDetails.billing_status === 'past_due';
                    const isCanceled = orgDetails.billing_status === 'canceled';

                    if (isLocked || trialExpired || badStatus || isPastDue || isCanceled) {
                        if (isMountedRef.current) {
                            setUser({
                                id: profile.id,
                                name: profile.name,
                                email: profile.email,
                                access_role: 'member',
                                organizationId: orgId
                            } as User);
                            setStatus('locked_billing');
                        }
                        isProcessingRef.current = false;
                        return;
                    }
                }
            }

            let ministry_functions: string[] = [];
            let ministry_role = 'member';
            let activeMinistry = '';

            try {

                if (guessedMinistry && allowedMinistries.includes(guessedMinistry)) {
                    activeMinistry = guessedMinistry;
                } else if (allowedMinistries.length > 0) {
                    activeMinistry = allowedMinistries[0];
                } else if (guessedMinistry && profile.is_super_admin && !orgId) {
                    activeMinistry = guessedMinistry;
                }

                // Sincronizar store e localStorage se o ministério ativo divergir do cache
                if (activeMinistry) {
                    const storeMid = useAppStore.getState().ministryId;
                    if (storeMid !== activeMinistry) {
                        useAppStore.getState().setMinistryId(activeMinistry);
                    }
                    if (typeof window !== 'undefined' && localStorage.getItem('ministry_id') !== activeMinistry) {
                        localStorage.setItem('ministry_id', activeMinistry);
                    }
                    // Se o profiles.ministry_id no banco divergir de um ministério permitido válido, sincroniza silenciosamente
                    if (profile.ministry_id !== activeMinistry && allowedMinistries.includes(activeMinistry)) {
                        updateProfileMinistry(profile.id, activeMinistry, orgId).catch((err) => {
                            console.warn("[SessionProvider] Failed to sync profile ministry:", err);
                        });
                    }
                }

                if (activeMinistry) {
                    if (activeMinistry === guessedMinistry && guessedAccess) {
                        ministry_functions = guessedAccess.functions;
                        ministry_role = guessedAccess.role;
                    } else {
                        const access = await fetchUserMinistryAccess(profile.id, activeMinistry, orgId);
                        ministry_functions = access.functions;
                        ministry_role = access.role;
                    }
                }
            } catch (e) {
                console.error("[SessionProvider] Error fetching details (non-critical):", e);
            }

            // Determine if org has active subscription (same logic as above)
            const hasActiveSubscription = !!orgDetails?.stripe_customer_id || !!orgDetails?.asaas_customer_id || !!orgDetails?.asaas_subscription_id;

            const authenticatedUser: User = {
                id: profile.id,
                name: profile.name || 'Usuário',
                email: profile.email || sessionUser.email,
                access_role: (profile.is_admin || profile.is_super_admin) ? 'admin' : (ministry_role === 'admin' ? 'admin' : 'member'),
                ministryId: activeMinistry,
                allowedMinistries,
                organizationId: orgId,
                isSuperAdmin: !!profile.is_super_admin,
                isOrgAdmin: !!profile.is_admin,
                isPro: orgDetails?.plan_type === 'pro' || orgDetails?.plan_type === 'enterprise',
                isEnterprise: orgDetails?.plan_type === 'enterprise',
                avatar_url: profile.avatar_url,
                whatsapp: profile.whatsapp,
                birthDate: profile.birth_date,
                ministry_functions,
                // Trial info
                trialDaysLeft: orgDetails?.trial_ends_at
                    ? Math.ceil((new Date(orgDetails.trial_ends_at).getTime() - Date.now()) / 86400000)
                    : null,
                isInEnterpriseTrial: orgDetails?.plan_type === 'enterprise' &&
                    !hasActiveSubscription &&
                    !!orgDetails?.trial_ends_at &&
                    new Date() <= new Date(orgDetails.trial_ends_at)
            };

            if (isStale()) {
                isProcessingRef.current = false;
                return;
            }
            if (isMountedRef.current) {
                setUser(authenticatedUser);
                setStatus('ready');
            }
            isProcessingRef.current = false;

        } catch (err: any) {
            isProcessingRef.current = false;
            console.error("[SessionProvider] Critical Error:", err);
            if (isMountedRef.current && !isStale()) {
                if (isSameUser) {
                    setStatus('ready');
                } else {
                    setError(err);
                    setStatus('error');
                }
            }
        } finally {
            isProcessingRef.current = false;
            const pending = pendingSessionUserRef.current;
            pendingSessionUserRef.current = null;
            if (pending && pending.id !== sessionUser.id && isMountedRef.current) {
                await processSessionInner(pending);
            }
        }
    }, []);

    const refreshSession = async () => {
        const sb = getSupabase();
        const session = await sb?.auth.getSession();
        const sessionUser = session?.data.session?.user;
        if (!sessionUser) return;
        
        await processSession(sessionUser);
    };

    useEffect(() => {
        userRef.current = user;
    }, [user]);

    useEffect(() => {
        const sb = getSupabase();
        if (!sb) {
            console.warn("[SessionProvider] Supabase client missing.");
            setStatus('unauthenticated');
            return;
        }

        const init = async () => {
            if (!isMountedRef.current) return;
            
            if (!userRef.current) {
                setStatus('authenticating');
            }
            
            let session = null;
            try {
                const { data, error: sessionError } = await sb.auth.getSession();
                if (sessionError) throw sessionError;
                session = data.session;
            } catch (e: any) {
                console.error("[SessionProvider] Session error:", e);
                if (isMountedRef.current) {
                    setError(e);
                    setStatus('error'); 
                }
                return;
            }

            if (session?.user) {
                await processSession(session.user);
            } else {
                if (isMountedRef.current) {
                    setUser(null);
                    setStatus('unauthenticated');
                }
            }

            const { data: { subscription } } = sb.auth.onAuthStateChange(async (event, currentSession) => {
                if (!isMountedRef.current) return;

                if (event === 'SIGNED_IN' && currentSession?.user) {
                    if (userRef.current?.id !== currentSession.user.id) {
                        sessionGenerationRef.current += 1;
                    }
                    // Guard: só reprocessa se for um login genuíno (novo usuário ou primeiro carregamento)
                    // TOKEN_REFRESHED também dispara SIGNED_IN em algumas versões, então verificamos se é o mesmo usuário
                    const isSameUser = userRef.current?.id === currentSession.user.id;
                    const isAlreadyReady = isSameUser && userRef.current !== null;
                    if (!isAlreadyReady) {
                        await processSession(currentSession.user);
                    }
                } else if (event === 'TOKEN_REFRESHED') {
                    // Token refresh é transparente — o JWT foi renovado mas a sessão não mudou.
                    // NÃO reprocessar a sessão completa para evitar re-renders/piscar.
                    // O Supabase já atualizou internamente o token nos headers das próximas requests.
                    console.log('[SessionProvider] Token refreshed silently, skipping reprocess.');
                } else if (event === 'SIGNED_OUT') {
                    sessionGenerationRef.current += 1;
                    pendingSessionUserRef.current = null;
                    setUser(null);
                    setStatus('unauthenticated');
                    clearServiceOrgContext();
                }
            });

            return subscription;
        };

        let authSubscription: any = null;
        init().then(sub => {
            authSubscription = sub;
            if (!isMountedRef.current && authSubscription) {
                authSubscription.unsubscribe();
            }
        });

        return () => {
            if (authSubscription) authSubscription.unsubscribe();
            if (activeChannelRef.current) activeChannelRef.current.unsubscribe();
        };
    }, [processSession]);

    const contextValue: SessionContextValue = { status, user, error, organization, refreshSession };

    return (
        <SessionContext.Provider value={contextValue}>
            {children}
        </SessionContext.Provider>
    );
};