import { getSupabase } from './client';
import { sendNotificationSQL } from './notifications';
import {
    canEditAvailability,
    hasMarkedAvailability,
    type AvailabilityCharge,
} from '../../utils/availabilityPending';
import {
    sendChargesWithConcurrency,
    type ChargeSendProgress,
} from '../../utils/availabilityChargeSend';

/**
 * Trava de edição no serviço (não só na tela): membro só salva o próprio
 * apontamento com a janela aberta ou, após o prazo, se a liderança reabriu
 * só para pendentes e ele ainda não marcou. Líder/admin do ministério e
 * admin da organização editam sempre, como hoje.
 */
const assertCanSaveAvailability = async (
    sb: any,
    orgId: string,
    ministryId: string,
    userId: string,
    targetMonth: string,
) => {
    const { data: auth } = await sb.auth.getUser();
    const actorId = auth?.user?.id;
    if (!actorId) throw new Error('Sessão expirada. Entre novamente.');

    const [{ data: profile }, { data: membership }, { data: ministry }] = await Promise.all([
        sb.from('profiles').select('is_admin, is_super_admin').eq('id', actorId).maybeSingle(),
        sb.from('ministry_members').select('role').eq('ministry_id', ministryId).eq('profile_id', actorId).maybeSingle(),
        // select('*') tolera as colunas de reabertura ainda não migradas
        sb.from('organization_ministries').select('*').eq('id', ministryId).eq('organization_id', orgId).maybeSingle(),
    ]);

    const isAdmin = Boolean(
        profile?.is_admin || profile?.is_super_admin || membership?.role === 'admin',
    );
    if (isAdmin) return;
    if (actorId !== userId) {
        throw new Error('Você só pode alterar o seu próprio apontamento de ausência.');
    }

    const [ty, tm] = targetMonth.split('-').map(Number);
    const nextMonth = tm === 12 ? `${ty + 1}-01` : `${ty}-${String(tm + 1).padStart(2, '0')}`;
    const { data: existingRows } = await sb
        .from('member_availability')
        .select('available_date, note')
        .eq('organization_id', orgId)
        .eq('ministry_id', ministryId)
        .eq('user_id', userId)
        .gte('available_date', `${targetMonth}-01`)
        .lt('available_date', `${nextMonth}-01`);

    const existingDates = (existingRows || []).flatMap((row: any) => {
        if (row.note === 'BLK') return [`${targetMonth}-BLK`];
        if (row.note === 'FREE') return [`${targetMonth}-FREE`];
        if (row.note && String(row.note).startsWith('NOTE:')) return [];
        return [row.note ? `${row.available_date}_${row.note}` : row.available_date];
    });

    const decision = canEditAvailability({
        isAdmin: false,
        windowStart: ministry?.availability_start,
        windowEnd: ministry?.availability_end,
        reopen: {
            until: ministry?.availability_reopen_until,
            month: ministry?.availability_reopen_month,
        },
        month: targetMonth,
        hasMarked: hasMarkedAvailability(existingDates, targetMonth),
    });

    if (!decision.allowed) {
        throw new Error(
            decision.reason === 'already_marked'
                ? 'Você já marcou sua indisponibilidade e o prazo de alteração terminou. Contate a liderança.'
                : 'O período de envio de ausências está fechado. Contate a liderança.',
        );
    }
};

/**
 * Cobrança de quem não marcou: uma notificação individual por pendente
 * (push + aviso no app, via sendNotificationSQL com targetUserId).
 * Nunca é um aviso coletivo: quem já marcou não recebe e ninguém vê
 * a cobrança do outro.
 */
export const sendAvailabilityChargesToPending = async (
    ministryId: string,
    orgId: string,
    charges: AvailabilityCharge[],
    onProgress?: (progress: ChargeSendProgress) => void,
): Promise<{ sent: number; failed: string[] }> => {
    // Paralelo com teto (5): cada envio invoca a Edge Function de push e
    // grava o aviso no app; em sequência, N pendentes demoravam N vezes
    // o tempo de um envio e a tela parecia travada.
    return sendChargesWithConcurrency(
        charges,
        async (charge) => {
            const result = await sendNotificationSQL(ministryId, orgId, {
                title: charge.title,
                message: charge.message,
                type: 'warning',
                actionLink: 'availability',
                targetUserId: charge.userId,
            }).catch(() => ({ success: false }));
            return Boolean(result?.success);
        },
        { onProgress },
    );
};


export const fetchMemberAvailabilityV2 = async (ministryId: string, orgId: string) => {
    const sb = getSupabase();
    if (!sb) throw new Error("Supabase client not initialized");

    // Paginação obrigatória: o PostgREST corta a resposta em 1000 linhas.
    // Sem paginar, ministério com muitas linhas (vários meses x membros)
    // perdia as marcas mais recentes na leitura — a ausência salva sumia
    // do calendário e do Relatório de Indisponibilidade, que leem daqui.
    const PAGE_SIZE = 1000;
    const data: any[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
        const { data: page, error } = await sb
            .from('member_availability')
            .select('id, user_id, available_date, note')
            .eq('organization_id', orgId)
            .eq('ministry_id', ministryId)
            .order('id', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);

        if (error) throw error;
        data.push(...(page || []));
        if (!page || page.length < PAGE_SIZE) break;
    }

    const map: Record<string, string[]> = {};
    const notes: Record<string, string> = {};

    data?.forEach((row: any) => {
        if (!map[row.user_id]) map[row.user_id] = [];

        const baseDate = row.available_date;

        // Marcador de mes inteiro bloqueado
        if (row.note === 'BLK') {
            map[row.user_id].push(`${baseDate.substring(0, 7)}-BLK`);
            return;
        }

        // Marcador de mes inteiro disponivel
        if (row.note === 'FREE') {
            map[row.user_id].push(`${baseDate.substring(0, 7)}-FREE`);
            return;
        }

        // Observacao geral do membro para o mes
        if (row.note && row.note.startsWith('NOTE:')) {
            const actualNote = row.note.substring(5);
            if (!/^\d{2}:\d{2}(:\d{2})?$/.test(actualNote.trim())) {
                const monthKey = row.available_date.substring(0, 7) + '-00';
                notes[`${row.user_id}_${monthKey}`] = actualNote;
            }
            return;
        }

        // Ausencia por periodo (M = manha, N = noite) ou dia inteiro
        if (row.note && ['M', 'N'].includes(row.note)) {
            map[row.user_id].push(`${baseDate}_${row.note}`);
        } else {
            map[row.user_id].push(baseDate);
        }
    });

    Object.keys(map).forEach(userId => {
        map[userId] = [...new Set(map[userId])];
    });

    return { availability: map, notes };
};

export const saveMemberAvailabilityV2 = async (orgId: string, ministryId: string, userId: string, dates: string[], notes: any, targetMonth: string) => {
    const sb = getSupabase();
    if (!sb) throw new Error("Supabase client not initialized");

    await assertCanSaveAvailability(sb, orgId, ministryId, userId, targetMonth);

    const [year, month] = targetMonth.split('-').map(Number);
    const next = new Date(year, month, 1);
    const nextMonth = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;



    const uniqueDates = [...new Set(dates.filter(d => d.startsWith(targetMonth)))];
    const rows: any[] = [];

    uniqueDates.forEach(dateString => {
        if (dateString.endsWith('-BLK')) {
            // Mes inteiro indisponivel
            rows.push({
                organization_id: orgId,
                ministry_id: ministryId,
                user_id: userId,
                available_date: `${targetMonth}-01`,
                note: 'BLK'
            });
        } else if (dateString.endsWith('-FREE')) {
            // Mes inteiro disponivel (sem ausencias marcadas)
            rows.push({
                organization_id: orgId,
                ministry_id: ministryId,
                user_id: userId,
                available_date: `${targetMonth}-01`,
                note: 'FREE'
            });
        } else {
            // Ausencia de dia ou periodo especifico
            const underscoreIdx = dateString.indexOf('_');
            if (underscoreIdx !== -1) {
                const dateOnly = dateString.substring(0, underscoreIdx);
                const period = dateString.substring(underscoreIdx + 1);
                rows.push({
                    organization_id: orgId,
                    ministry_id: ministryId,
                    user_id: userId,
                    available_date: dateOnly,
                    note: period
                });
            } else {
                rows.push({
                    organization_id: orgId,
                    ministry_id: ministryId,
                    user_id: userId,
                    available_date: dateString,
                    note: null
                });
            }
        }
    });

    // Salva observacao geral do mes
    const noteKey = `${targetMonth}-00`;
    const generalNote = notes[noteKey];
    if (generalNote && generalNote.trim()) {
        rows.push({
            organization_id: orgId,
            ministry_id: ministryId,
            user_id: userId,
            available_date: `${targetMonth}-01`,
            note: `NOTE:${generalNote.trim()}`
        });
    }

    // Reconciliação cirúrgica por diff para evitar wipe temporário da tela via Supabase Realtime
    const { data: existingRows, error: fetchErr } = await sb
        .from('member_availability')
        .select('id, available_date, note')
        .eq('organization_id', orgId)
        .eq('ministry_id', ministryId)
        .eq('user_id', userId)
        .gte('available_date', `${targetMonth}-01`)
        .lt('available_date', `${nextMonth}-01`);

    if (fetchErr) throw fetchErr;

    const sig = (r: { available_date: string; note?: string | null }) => `${r.available_date}|${r.note || ''}`;
    const existingMap = new Map((existingRows || []).map((r: any) => [sig(r), r.id]));
    const desiredSigs = new Set(rows.map(r => sig(r)));

    // 1. Remove apenas registros que foram desmarcados
    const idsToDelete = (existingRows || [])
        .filter((r: any) => !desiredSigs.has(sig(r)))
        .map((r: any) => r.id);

    if (idsToDelete.length > 0) {
        const { error: delError } = await sb
            .from('member_availability')
            .delete()
            .in('id', idsToDelete);
        if (delError) throw delError;
    }

    // 2. Insere apenas novos registros que não existiam previamente
    const rowsToInsert = rows.filter(r => !existingMap.has(sig(r)));
    if (rowsToInsert.length > 0) {
        const { error: insError } = await sb
            .from('member_availability')
            .insert(rowsToInsert);
        if (insError) throw insError;
    }

    // 3. Confirma no banco o que foi salvo. Escrita filtrada em silêncio
    // (ex.: RLS) volta sem erro e sem persistir: sem esta conferência a
    // tela mostrava sucesso e a marca simplesmente não ficava salva.
    const { data: savedRows, error: verifyErr } = await sb
        .from('member_availability')
        .select('available_date, note')
        .eq('organization_id', orgId)
        .eq('ministry_id', ministryId)
        .eq('user_id', userId)
        .gte('available_date', `${targetMonth}-01`)
        .lt('available_date', `${nextMonth}-01`);

    if (verifyErr) throw verifyErr;

    const savedSigs = new Set((savedRows || []).map((r: any) => sig(r)));
    const missing = [...desiredSigs].filter(s => !savedSigs.has(s));
    const leftover = [...savedSigs].filter(s => !desiredSigs.has(s));
    if (missing.length > 0 || leftover.length > 0) {
        throw new Error(
            'O salvamento não foi confirmado pelo servidor e nada foi dado como salvo. Tente novamente; se persistir, avise a liderança.',
        );
    }
};

export const fetchMinistryAvailability = async (ministryId: string, orgId: string) => {
    return fetchMemberAvailabilityV2(ministryId, orgId);
};

export const saveMemberAvailability = async (ministryId: string, orgId: string, userId: string, dates: string[], notes: any, monthTarget?: string) => {
    return saveMemberAvailabilityV2(orgId, ministryId, userId, dates, notes, monthTarget || "");
};
