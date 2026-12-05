import React, { useEffect, useState, useCallback, useRef } from 'react';
import { parentApi } from '../../services/parentApi';
import { sanitizeErrorMessage } from '../../services/apiHelpers';
import { Clock, Download, Loader2, AlertCircle, CreditCard, UserCheck, Calendar, RefreshCw, GraduationCap, AlertTriangle } from 'lucide-react';
import { format } from 'date-fns';
import { fr, enUS } from 'date-fns/locale';
import { formatMontant } from '../../utils/helpers';
import { generatePaymentReceipt } from '../../utils/pdfUtils';
import { useStore } from '../../store/useStore';
import { t } from '../../i18n';
import type { Language } from '../../i18n';

export type HistoryStatus = 'loading' | 'no_children' | 'error' | 'empty' | 'has_data';
export type CategoryLoadStatus = 'loading' | 'success' | 'partial' | 'error';

export interface CategoryState<T> {
    status: CategoryLoadStatus;
    items: T[];
    error: string;
    warning: string;
}

const INITIAL_CATEGORY_STATE: CategoryState<any> = {
    status: 'loading',
    items: [],
    error: '',
    warning: ''
};

function getSafeErrorMessage(reason: any, fallback: string): string {
    const raw = reason?.message || reason?.error;
    if (typeof raw === 'string' && raw.trim()) {
        return sanitizeErrorMessage(raw, reason?.status || 500);
    }
    return fallback;
}

function buildCategoryOutcome<T>(
    items: T[],
    failures: number,
    totalChildren: number,
    firstErrReason: any,
    loadErrorMsg: string,
    partialWarningMsg: string
): CategoryState<T> {
    if (totalChildren > 0 && failures === totalChildren) {
        return {
            status: 'error',
            items: [],
            error: getSafeErrorMessage(firstErrReason, loadErrorMsg),
            warning: ''
        };
    }
    if (failures > 0) {
        return {
            status: 'partial',
            items,
            error: '',
            warning: partialWarningMsg
        };
    }
    return {
        status: 'success',
        items,
        error: '',
        warning: ''
    };
}

export const ParentHistorique: React.FC = () => {
    const { language, settings } = useStore();
    const user = useStore((s) => s.user);
    const [payments, setPayments] = useState<any[]>([]);
    const [presences, setPresences] = useState<any[]>([]);
    const [paymentsState, setPaymentsState] = useState<CategoryState<any>>(INITIAL_CATEGORY_STATE);
    const [presencesState, setPresencesState] = useState<CategoryState<any>>(INITIAL_CATEGORY_STATE);
    const [activeTab, setActiveTab] = useState<'payments' | 'presences'>('payments');
    const [status, setStatus] = useState<HistoryStatus>('loading');
    const [error, setError] = useState<string>('');
    const [partialWarningByTab, setPartialWarningByTab] = useState<{ payments: string; presences: string }>({
        payments: '',
        presences: ''
    });
    const prevUserIdRef = useRef<string | undefined>(user?.id);
    const activeUserIdRef = useRef<string | undefined>(user?.id);
    const reqSeqRef = useRef(0);
    const categorySeqRef = useRef<{ payments: number; presences: number }>({ payments: 0, presences: 0 });
    const childrenRef = useRef<any[]>([]);
    const mountedRef = useRef(true);

    activeUserIdRef.current = user?.id;

    const partialWarning = partialWarningByTab[activeTab];

    const processPaymentsSettled = useCallback((paySettled: PromiseSettledResult<any>[], children: any[]) => {
        const successfulPayments: any[] = [];
        let payFailures = 0;
        let firstErrReason: any = null;

        paySettled.forEach((res, idx) => {
            if (res.status === 'fulfilled' && res.value && Array.isArray(res.value.payments)) {
                const childInfo = res.value.student || children[idx];
                res.value.payments.forEach((p: any) => {
                    successfulPayments.push({
                        ...p,
                        studentName: `${childInfo.prenom || ''} ${childInfo.nom || ''}`.trim(),
                        classe: childInfo.classe || ''
                    });
                });
            } else {
                payFailures++;
                if (!firstErrReason) {
                    firstErrReason = res.status === 'rejected' ? res.reason : null;
                }
            }
        });

        successfulPayments.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

        const state = buildCategoryOutcome(
            successfulPayments,
            payFailures,
            children.length,
            firstErrReason,
            t(language as Language, 'parent.paymentsLoadError') || 'Impossible de charger les paiements.',
            t(language as Language, 'parent.paymentsPartialWarning') || "Certaines données n'ont pas pu être synchronisées pour certains élèves — certaines données de paiement sont indisponibles."
        );

        return { state, successfulPayments, payFailures, firstErrReason };
    }, [language]);

    const processPresencesSettled = useCallback((presSettled: PromiseSettledResult<any>[], children: any[]) => {
        const successfulPresences: any[] = [];
        let presFailures = 0;
        let firstErrReason: any = null;

        presSettled.forEach((res, idx) => {
            if (res.status === 'fulfilled' && res.value && Array.isArray(res.value.presences)) {
                const childInfo = children[idx];
                res.value.presences.forEach((p: any) => {
                    successfulPresences.push({
                        ...p,
                        studentName: `${childInfo.prenom || ''} ${childInfo.nom || ''}`.trim(),
                        classe: childInfo.classe || ''
                    });
                });
            } else {
                presFailures++;
                if (!firstErrReason) {
                    firstErrReason = res.status === 'rejected' ? res.reason : null;
                }
            }
        });

        successfulPresences.sort((a, b) => {
            const timeA = new Date(a.date + 'T' + (a.heure || '00:00')).getTime();
            const timeB = new Date(b.date + 'T' + (b.heure || '00:00')).getTime();
            return timeB - timeA;
        });

        const state = buildCategoryOutcome(
            successfulPresences,
            presFailures,
            children.length,
            firstErrReason,
            t(language as Language, 'parent.presencesLoadError') || 'Impossible de charger les présences.',
            t(language as Language, 'parent.presencesPartialWarning') || "Certaines données n'ont pas pu être synchronisées pour certains élèves — certaines données de présence sont indisponibles."
        );

        return { state, successfulPresences, presFailures, firstErrReason };
    }, [language]);

    const purgeSessionState = useCallback((nextStatus: HistoryStatus) => {
        childrenRef.current = [];
        setPayments([]);
        setPresences([]);
        setPaymentsState({ ...INITIAL_CATEGORY_STATE, status: nextStatus === 'loading' ? 'loading' : 'success' });
        setPresencesState({ ...INITIAL_CATEGORY_STATE, status: nextStatus === 'loading' ? 'loading' : 'success' });
        setPartialWarningByTab({ payments: '', presences: '' });
        setError('');
        setStatus(nextStatus);
    }, []);

    const fetchAllData = useCallback(async () => {
        const seq = ++reqSeqRef.current;
        const paySeq = ++categorySeqRef.current.payments;
        const presSeq = ++categorySeqRef.current.presences;
        const requestUserId = activeUserIdRef.current;

        const isStale = () =>
            seq !== reqSeqRef.current ||
            paySeq !== categorySeqRef.current.payments ||
            presSeq !== categorySeqRef.current.presences ||
            !mountedRef.current ||
            activeUserIdRef.current !== requestUserId;

        if (!requestUserId) {
            purgeSessionState('no_children');
            return;
        }

        setStatus('loading');
        setError('');
        setPartialWarningByTab({ payments: '', presences: '' });
        setPaymentsState(INITIAL_CATEGORY_STATE);
        setPresencesState(INITIAL_CATEGORY_STATE);

        try {
            const dash = await parentApi.getDashboard();
            if (isStale()) return;

            const children = Array.isArray(dash?.students) ? dash.students : [];
            childrenRef.current = children;

            // A7 : Si children.length === 0, état no_children sans requêter payments/presences
            if (children.length === 0) {
                setPayments([]);
                setPresences([]);
                setPaymentsState({ status: 'success', items: [], error: '', warning: '' });
                setPresencesState({ status: 'success', items: [], error: '', warning: '' });
                setStatus('no_children');
                return;
            }

            // A8 : Utiliser Promise.allSettled pour isoler les erreurs par enfant et par catégorie
            const [paySettled, presSettled] = await Promise.all([
                Promise.allSettled(children.map((c: any) => parentApi.getPayments(c.id))),
                Promise.allSettled(children.map((c: any) => parentApi.getPresences(c.id)))
            ]);
            if (isStale()) return;

            const payResult = processPaymentsSettled(paySettled, children);
            const presResult = processPresencesSettled(presSettled, children);
            const { payFailures } = payResult;
            const { presFailures } = presResult;

            // Ne marquer l'état global comme en erreur QUE si TOUTES les requêtes échouent
            if (payFailures === children.length && presFailures === children.length) {
                const errMsg = getSafeErrorMessage(
                    payResult.firstErrReason || presResult.firstErrReason,
                    t(language as Language, 'parent.historyLoadError') || "Impossible de charger l'historique."
                );
                setPayments([]);
                setPresences([]);
                setPaymentsState(payResult.state);
                setPresencesState(presResult.state);
                setPartialWarningByTab({ payments: '', presences: '' });
                setError(errMsg);
                setStatus('error');
                return;
            }

            setPayments(payResult.successfulPayments);
            setPresences(presResult.successfulPresences);
            setPaymentsState(payResult.state);
            setPresencesState(presResult.state);
            setPartialWarningByTab({
                payments: payResult.state.warning,
                presences: presResult.state.warning
            });

            if (payResult.successfulPayments.length === 0 && presResult.successfulPresences.length === 0) {
                setStatus('empty');
            } else {
                setStatus('has_data');
            }
        } catch (err: any) {
            if (isStale()) return;
            console.error('[ParentHistorique] Erreur chargement:', err);
            const errMsg = getSafeErrorMessage(
                err,
                t(language as Language, 'parent.historyLoadError') || "Impossible de charger l'historique."
            );
            setPayments([]);
            setPresences([]);
            setPaymentsState({ status: 'error', items: [], error: errMsg, warning: '' });
            setPresencesState({ status: 'error', items: [], error: errMsg, warning: '' });
            setPartialWarningByTab({ payments: '', presences: '' });
            setError(errMsg);
            setStatus('error');
        }
    }, [language, processPaymentsSettled, processPresencesSettled, purgeSessionState]);

    const retryCategory = useCallback(async (category: 'payments' | 'presences') => {
        const children = childrenRef.current;
        if (!activeUserIdRef.current) {
            purgeSessionState('no_children');
            return;
        }
        if (children.length === 0) {
            await fetchAllData();
            return;
        }

        const globalSeq = reqSeqRef.current;
        const catSeq = ++categorySeqRef.current[category];
        const requestUserId = activeUserIdRef.current;
        const isStale = () =>
            globalSeq !== reqSeqRef.current ||
            catSeq !== categorySeqRef.current[category] ||
            !mountedRef.current ||
            activeUserIdRef.current !== requestUserId;

        setPartialWarningByTab((prev) => ({ ...prev, [category]: '' }));
        if (category === 'payments') {
            setPaymentsState((prev) => ({ ...prev, status: 'loading', error: '', warning: '' }));
        } else {
            setPresencesState((prev) => ({ ...prev, status: 'loading', error: '', warning: '' }));
        }

        try {
            if (category === 'payments') {
                const paySettled = await Promise.allSettled(children.map((c: any) => parentApi.getPayments(c.id)));
                if (isStale()) return;

                const payResult = processPaymentsSettled(paySettled, children);
                setPayments(payResult.successfulPayments);
                setPaymentsState(payResult.state);
                setPartialWarningByTab((prev) => ({ ...prev, payments: payResult.state.warning }));
                setStatus((prevStatus) => {
                    if (payResult.successfulPayments.length > 0 || presencesState.items.length > 0) return 'has_data';
                    if (payResult.state.status === 'error' && presencesState.status === 'error') return 'error';
                    return prevStatus === 'no_children' ? 'no_children' : 'empty';
                });
            } else {
                const presSettled = await Promise.allSettled(children.map((c: any) => parentApi.getPresences(c.id)));
                if (isStale()) return;

                const presResult = processPresencesSettled(presSettled, children);
                setPresences(presResult.successfulPresences);
                setPresencesState(presResult.state);
                setPartialWarningByTab((prev) => ({ ...prev, presences: presResult.state.warning }));
                setStatus((prevStatus) => {
                    if (paymentsState.items.length > 0 || presResult.successfulPresences.length > 0) return 'has_data';
                    if (paymentsState.status === 'error' && presResult.state.status === 'error') return 'error';
                    return prevStatus === 'no_children' ? 'no_children' : 'empty';
                });
            }
        } catch (err: any) {
            if (isStale()) return;
            const fallback = category === 'payments'
                ? (t(language as Language, 'parent.paymentsLoadError') || 'Impossible de charger les paiements.')
                : (t(language as Language, 'parent.presencesLoadError') || 'Impossible de charger les présences.');
            const errMsg = getSafeErrorMessage(err, fallback);
            if (category === 'payments') {
                setPayments([]);
                setPaymentsState({ status: 'error', items: [], error: errMsg, warning: '' });
            } else {
                setPresences([]);
                setPresencesState({ status: 'error', items: [], error: errMsg, warning: '' });
            }
        }
    }, [fetchAllData, language, paymentsState.items.length, paymentsState.status, presencesState.items.length, presencesState.status, processPaymentsSettled, processPresencesSettled, purgeSessionState]);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            reqSeqRef.current += 1;
            categorySeqRef.current.payments += 1;
            categorySeqRef.current.presences += 1;
        };
    }, []);

    useEffect(() => {
        fetchAllData();
    }, [fetchAllData]);

    useEffect(() => {
        if (prevUserIdRef.current !== user?.id) {
            prevUserIdRef.current = user?.id;
            reqSeqRef.current += 1;
            categorySeqRef.current.payments += 1;
            categorySeqRef.current.presences += 1;
            if (!user?.id) {
                purgeSessionState('no_children');
                return;
            }
            purgeSessionState('loading');
            fetchAllData();
        }
    }, [user?.id, fetchAllData, purgeSessionState]);

    const downloadReceipt = async (payment: any) => {
        const studentObj = {
            nom: payment.studentName || '',
            classe: payment.classe || '',
        };
        try {
            await generatePaymentReceipt(payment, studentObj, settings, language);
        } catch (err) {
            console.error('Erreur génération reçu:', err);
        }
    };

    // État 1 : Chargement
    if (status === 'loading') {
        return (
            <div className="flex flex-col items-center justify-center py-20 text-slate-500">
                <Loader2 className="w-10 h-10 animate-spin text-[#f97316] mb-4" />
                <p>{t(language as Language, 'parent.loadingHistory') || "Chargement de votre historique..."}</p>
            </div>
        );
    }

    // État 2 : Aucun enfant rattaché
    if (status === 'no_children') {
        return (
            <div className="space-y-6">
                <div className="flex items-center gap-3">
                    <Clock className="w-6 h-6 text-[#f97316]" />
                    <h2 className="text-2xl font-bold text-slate-800">{t(language as Language, 'parent.fullHistory') || "Historique complet"}</h2>
                </div>

                <div className="bg-white rounded-3xl p-14 text-center border border-dashed border-slate-200 shadow-sm max-w-xl mx-auto my-8">
                    <GraduationCap className="w-16 h-16 text-slate-300 mx-auto mb-4" />
                    <h3 className="text-lg font-bold text-slate-800 mb-2">
                        {t(language as Language, 'parent.noChildLinked') || "Aucun enfant rattaché"}
                    </h3>
                    <p className="text-slate-500 text-sm max-w-md mx-auto mb-6">
                        {t(language as Language, 'parent.noChildHistoryDesc') || "Aucun enfant n'est rattaché à votre compte. Aucun historique de paiement n'est disponible."}
                    </p>
                    <button
                        onClick={() => useStore.getState().setCurrentPage('parent_dashboard')}
                        className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow transition"
                    >
                        {t(language as Language, 'parentDashboard.parentSpace') || "Retour à l'espace parent"}
                    </button>
                </div>
            </div>
        );
    }

    // État 3 : Erreur globale (dashboard en erreur ou toutes les requêtes paiements + présences échouées)
    if (status === 'error') {
        const bothCategoriesFailed =
            childrenRef.current.length > 0 &&
            paymentsState.status === 'error' &&
            presencesState.status === 'error';

        return (
            <div className="space-y-6">
                <div className="flex items-center gap-3">
                    <Clock className="w-6 h-6 text-[#f97316]" />
                    <h2 className="text-2xl font-bold text-slate-800">{t(language as Language, 'parent.fullHistory') || "Historique complet"}</h2>
                </div>

                <div className="bg-red-50 border border-red-100 rounded-2xl p-8 text-center max-w-lg mx-auto my-12 shadow-sm">
                    <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
                    <h3 className="text-lg font-bold text-red-900 mb-2">
                        {t(language as Language, 'parent.historyLoadError') || "Impossible de charger l'historique"}
                    </h3>
                    <p className="text-red-700 text-sm mb-4">{error}</p>
                    {bothCategoriesFailed && (
                        <div className="text-left text-xs text-red-800 bg-white/70 border border-red-200 rounded-xl p-3 mb-6 space-y-1">
                            <div>• {t(language as Language, 'parent.paymentsLoadError') || "Impossible de charger les paiements."}</div>
                            <div>• {t(language as Language, 'parent.presencesLoadError') || "Impossible de charger les présences."}</div>
                        </div>
                    )}
                    <button
                        onClick={() => fetchAllData()}
                        className="inline-flex items-center gap-2 px-6 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl shadow transition"
                    >
                        <RefreshCw className="w-4 h-4" /> {t(language as Language, 'common.retry') || 'Réessayer'}
                    </button>
                </div>
            </div>
        );
    }

    const activeCategoryState = activeTab === 'payments' ? paymentsState : presencesState;
    const activeCategoryErrorTitle = activeTab === 'payments'
        ? (t(language as Language, 'parent.paymentsLoadError') || 'Impossible de charger les paiements.')
        : (t(language as Language, 'parent.presencesLoadError') || 'Impossible de charger les présences.');

    // États 4 & 5 : Empty ou Has_Data (présentation isolée par onglet)
    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <Clock className="w-6 h-6 text-[#f97316]" />
                    <h2 className="text-2xl font-bold text-slate-800">{t(language as Language, 'parent.fullHistory') || "Historique complet"}</h2>
                </div>

                <div className="flex bg-slate-100 p-1 rounded-xl">
                    <button
                        onClick={() => setActiveTab('payments')}
                        className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-all ${activeTab === 'payments' ? 'bg-white text-[#f97316] shadow-sm' : 'text-slate-500 hover:text-slate-700'
                            }`}
                    >
                        <CreditCard className="w-4 h-4" /> {t(language as Language, 'dashboard.payments') || "Paiements"}
                    </button>
                    <button
                        onClick={() => setActiveTab('presences')}
                        className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-all ${activeTab === 'presences' ? 'bg-white text-[#f97316] shadow-sm' : 'text-slate-500 hover:text-slate-700'
                            }`}
                    >
                        <UserCheck className="w-4 h-4" /> {t(language as Language, 'dashboard.presences') || "Présences"}
                    </button>
                </div>
            </div>

            {partialWarning && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-amber-800 flex items-center justify-between gap-3 text-sm">
                    <div className="flex items-center gap-3">
                        <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600" />
                        <span>{partialWarning}</span>
                    </div>
                    <button
                        onClick={() => retryCategory(activeTab)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-900 font-semibold rounded-lg transition shrink-0"
                    >
                        <RefreshCw className="w-3.5 h-3.5" /> {t(language as Language, 'common.retry') || 'Réessayer'}
                    </button>
                </div>
            )}

            <div className="bg-white rounded-3xl shadow-sm border border-slate-100 overflow-hidden">
                {activeCategoryState.status === 'loading' ? (
                    <div className="flex flex-col items-center justify-center py-16 text-slate-500">
                        <Loader2 className="w-8 h-8 animate-spin text-[#f97316] mb-3" />
                        <p className="text-sm">{t(language as Language, 'parent.loadingHistory') || "Chargement de votre historique..."}</p>
                    </div>
                ) : activeCategoryState.status === 'error' ? (
                    <div className="p-8 text-center bg-red-50/60">
                        <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-3" />
                        <h3 className="text-base font-bold text-red-900 mb-1">
                            {activeCategoryErrorTitle}
                        </h3>
                        {activeCategoryState.error && activeCategoryState.error !== activeCategoryErrorTitle && (
                            <p className="text-red-700 text-sm mb-5">{activeCategoryState.error}</p>
                        )}
                        <button
                            onClick={() => retryCategory(activeTab)}
                            className="inline-flex items-center gap-2 px-5 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-bold rounded-xl shadow transition mt-2"
                        >
                            <RefreshCw className="w-4 h-4" /> {t(language as Language, 'common.retry') || 'Réessayer'}
                        </button>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        {activeTab === 'payments' ? (
                            <table className="w-full text-left">
                                <thead>
                                    <tr className="bg-slate-50 border-b border-slate-100">
                                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t(language as Language, 'common.date') || "Date"}</th>
                                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t(language as Language, 'parent.child') || "Enfant"}</th>
                                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t(language as Language, 'payments.amount') || "Montant"}</th>
                                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-right">{t(language as Language, 'common.actions') || "Action"}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {payments.length === 0 ? (
                                        <tr><td colSpan={4} className="py-12 text-center text-slate-400">{t(language as Language, 'parent.noPayment') || "Aucun paiement."}</td></tr>
                                    ) : (
                                        payments.map(p => (
                                            <tr key={p.id} className="hover:bg-slate-50/50 transition-colors">
                                                <td className="px-6 py-4 text-sm text-slate-600">
                                                    {p.date ? format(new Date(p.date), 'dd MMM yyyy', { locale: language === 'en' ? enUS : fr }) : '-'}
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className="font-bold text-slate-800">{p.studentName}</div>
                                                    <div className="text-xs text-slate-500">{p.classe}</div>
                                                </td>
                                                <td className="px-6 py-4 font-black text-emerald-600">
                                                    {formatMontant(p.montant, useStore.getState().currency)}
                                                </td>
                                                <td className="px-6 py-4 text-right">
                                                    <button onClick={() => downloadReceipt(p)} className="p-2 text-[#f97316] hover:bg-blue-50 rounded-xl">
                                                        <Download className="w-5 h-5" />
                                                    </button>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        ) : (
                            <table className="w-full text-left">
                                <thead>
                                    <tr className="bg-slate-50 border-b border-slate-100">
                                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t(language as Language, 'parent.dateAndTime') || "Date & Heure"}</th>
                                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t(language as Language, 'parent.child') || "Enfant"}</th>
                                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t(language as Language, 'common.status') || "Statut"}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {presences.length === 0 ? (
                                        <tr><td colSpan={3} className="py-12 text-center text-slate-400">{t(language as Language, 'parent.noPresence') || "Aucun pointage."}</td></tr>
                                    ) : (
                                        presences.map(p => (
                                            <tr key={p.id} className="hover:bg-slate-50/50 transition-colors">
                                                <td className="px-6 py-4">
                                                    <div className="flex items-center gap-2 text-sm font-bold text-slate-700">
                                                        <Calendar className="w-4 h-4 text-slate-400" />
                                                        {p.date ? format(new Date(p.date), 'dd MMMM', { locale: language === 'en' ? enUS : fr }) : '-'}
                                                    </div>
                                                    <div className="text-xs text-slate-500 ml-6">{p.heure}</div>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className="font-bold text-slate-800">{p.studentName}</div>
                                                    <div className="text-xs text-slate-500">{p.classe}</div>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${p.statut === 'present' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                                                        }`}>
                                                        {p.statut === 'present' ? (t(language as Language, 'presences.atSchool') || 'À L\'ÉCOLE') : p.statut}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};
