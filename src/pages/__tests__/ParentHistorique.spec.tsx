// src/pages/__tests__/ParentHistorique.spec.tsx
import React from 'react';
import { render, screen, waitFor, act, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ParentHistorique } from '../parent/ParentHistorique';
import { parentApi } from '../../services/parentApi';
import { useStore } from '../../store/useStore';
import { ApiError } from '../../services/apiHelpers';

describe('PHASE 3 — Tests Comportementaux React Réels : ParentHistorique (H-R01 à H-R06)', () => {
  const child1 = { id: 'c-1', nom: 'DOSSOU', prenom: 'Jean Paul', classe: 'CM2' };
  const child2 = { id: 'c-2', nom: 'DOSSOU', prenom: 'Marie', classe: 'CE1' };

  const payment1 = {
    id: 'pay-1',
    date: '2026-11-20T10:00:00.000Z',
    montant: 25000,
    recu: 'REC-001'
  };

  const presence1 = {
    id: 'pres-1',
    student_id: 'c-1',
    date: '2026-11-20',
    heure: '08:05',
    statut: 'present'
  };

  beforeEach(() => {
    cleanup();
    useStore.setState({
      user: { id: 'parent-1', nom: 'ZE Caroline', role: 'parent', schoolSlug: 'test' } as any,
      currency: 'FCFA',
      language: 'fr',
      settings: {} as any
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // ── H-R01 : Aucun enfant rattaché ─────────────────────────────────────────
  it('H-R01: Aucun enfant rattaché => Aucune requête de paiement émise, état vide propre', async () => {
    vi.spyOn(parentApi, 'getDashboard').mockResolvedValue({ students: [] });
    const getPaymentsSpy = vi.spyOn(parentApi, 'getPayments');
    const getPresencesSpy = vi.spyOn(parentApi, 'getPresences');

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(screen.getByText("Aucun enfant rattaché")).toBeTruthy();
    });

    expect(screen.getByText(/Aucun historique de paiement n'est disponible/i)).toBeTruthy();

    // Vérifie qu'AUCUNE requête de paiement ni présence n'a été émise
    expect(getPaymentsSpy).not.toHaveBeenCalled();
    expect(getPresencesSpy).not.toHaveBeenCalled();

    // Vérifie l'absence de message d'erreur
    expect(screen.queryByText(/Impossible de charger l'historique/i)).toBeNull();
  });

  // ── H-R02 : Enfants présents mais aucun paiement ──────────────────────────
  it('H-R02: Aucun paiement enregistré => Affiche "Aucun paiement." sans bannière d’erreur', async () => {
    vi.spyOn(parentApi, 'getDashboard').mockResolvedValue({ students: [child1 as any] });
    vi.spyOn(parentApi, 'getPayments').mockResolvedValue({
      student: child1,
      payments: []
    });
    vi.spyOn(parentApi, 'getPresences').mockResolvedValue({ presences: [] });

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(screen.getByText("Aucun paiement.")).toBeTruthy();
    });

    // L'en-tête de tableau est bien présent
    expect(screen.getByText("Historique complet")).toBeTruthy();

    // Aucune bannière d'erreur contradictoire n'apparaît
    expect(screen.queryByText(/Impossible de charger l'historique/i)).toBeNull();
  });

  // ── H-R03 : Erreur technique globale ─────────────────────────────────────
  it('H-R03: Erreur technique globale => Affiche l’écran d’erreur SANS le tableau "Aucun paiement"', async () => {
    vi.spyOn(parentApi, 'getDashboard').mockRejectedValue(new ApiError('Table indisponible (42P01)', 500));

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(screen.getByText(/Impossible de charger l'historique/i)).toBeTruthy();
      expect(screen.getByRole('button', { name: /Réessayer/i })).toBeTruthy();
    });

    // Éradication du double affichage contradictoire : le message "Aucun paiement." ne doit PAS être présent
    expect(screen.queryByText("Aucun paiement.")).toBeNull();
  });

  // ── H-R04 : Paiements disponibles ────────────────────────────────────────
  it('H-R04: Paiements disponibles => Affiche les lignes de transactions formatées', async () => {
    vi.spyOn(parentApi, 'getDashboard').mockResolvedValue({ students: [child1 as any] });
    vi.spyOn(parentApi, 'getPayments').mockResolvedValue({
      student: child1,
      payments: [payment1]
    });
    vi.spyOn(parentApi, 'getPresences').mockResolvedValue({ presences: [] });

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(screen.getByText("Jean Paul DOSSOU")).toBeTruthy();
      expect(screen.getByText("25 000 FCFA")).toBeTruthy();
    });

    // Le message "Aucun paiement" ne doit pas apparaître
    expect(screen.queryByText("Aucun paiement.")).toBeNull();
  });

  // ── H-R05 : Résultat partiel avec Promise.allSettled ──────────────────────
  it('H-R05: Échec sur 1 enfant parmi 2 => Les données valides s’affichent avec bandeau partiel', async () => {
    vi.spyOn(parentApi, 'getDashboard').mockResolvedValue({ students: [child1 as any, child2 as any] });

    // Enfant 1 réussit
    vi.spyOn(parentApi, 'getPayments')
      .mockResolvedValueOnce({ student: child1, payments: [payment1] })
      // Enfant 2 échoue
      .mockRejectedValueOnce(new ApiError('Accès non autorisé élève 2', 403));

    vi.spyOn(parentApi, 'getPresences').mockResolvedValue({ presences: [] });

    render(<ParentHistorique />);

    await waitFor(() => {
      // Les données de l'enfant 1 sont bien visibles
      expect(screen.getByText("Jean Paul DOSSOU")).toBeTruthy();
      expect(screen.getByText("25 000 FCFA")).toBeTruthy();
    });

    // Un bandeau discret de synchronisation partielle s'affiche
    expect(screen.getByText(/Certaines données n'ont pas pu être synchronisées/i)).toBeTruthy();

    // Pas de blocage global
    expect(screen.queryByText(/Impossible de charger l'historique/i)).toBeNull();
  });

  // ── H-R06 : Changement de session ────────────────────────────────────────
  it('H-R06: Changement d’utilisateur => L’historique précédent est immédiatement purgé', async () => {
    vi.spyOn(parentApi, 'getDashboard')
      .mockResolvedValueOnce({ students: [child1 as any] })
      .mockResolvedValueOnce({ students: [] });

    vi.spyOn(parentApi, 'getPayments').mockResolvedValue({
      student: child1,
      payments: [payment1]
    });
    vi.spyOn(parentApi, 'getPresences').mockResolvedValue({ presences: [] });

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(screen.getByText("Jean Paul DOSSOU")).toBeTruthy();
    });

    // Déconnexion / switch vers un autre utilisateur
    await act(async () => {
      useStore.setState({
        user: { id: 'parent-2', nom: 'Autre Parent', role: 'parent' } as any
      });
    });

    await waitFor(() => {
      expect(screen.queryByText("Jean Paul DOSSOU")).toBeNull();
      expect(screen.getByText("Aucun enfant rattaché")).toBeTruthy();
    });
  });

  // ══════════════════════════════════════════════════════════════════════════
  // PHASE 5 — ISOLATION PAIEMENTS / PRÉSENCES, SESSIONS & RÉESSAI (S1 à S12)
  // ══════════════════════════════════════════════════════════════════════════

  it('S1: Paiements 200+[] et Présences 200+[] => Deux états vides, aucune erreur ni avertissement', async () => {
    vi.spyOn(parentApi, 'getDashboard').mockResolvedValue({ students: [child1 as any] });
    vi.spyOn(parentApi, 'getPayments').mockResolvedValue({ student: child1, payments: [] });
    vi.spyOn(parentApi, 'getPresences').mockResolvedValue({ presences: [] });

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(screen.getByText("Aucun paiement.")).toBeTruthy();
    });
    expect(screen.queryByText(/Impossible de charger/i)).toBeNull();
    expect(screen.queryByText(/Certaines données/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Présences/i }));

    await waitFor(() => {
      expect(screen.getByText("Aucun pointage.")).toBeTruthy();
    });
    expect(screen.queryByText(/Impossible de charger/i)).toBeNull();
    expect(screen.queryByText(/Certaines données/i)).toBeNull();
  });

  it('S2: Paiements 200+données et Présences 200+données => Deux historiques affichés', async () => {
    vi.spyOn(parentApi, 'getDashboard').mockResolvedValue({ students: [child1 as any] });
    vi.spyOn(parentApi, 'getPayments').mockResolvedValue({ student: child1, payments: [payment1] });
    vi.spyOn(parentApi, 'getPresences').mockResolvedValue({ presences: [presence1] });

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(screen.getByText("25 000 FCFA")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Présences/i }));

    await waitFor(() => {
      expect(screen.getByText("08:05")).toBeTruthy();
      expect(screen.getByText("Jean Paul DOSSOU")).toBeTruthy();
    });
  });

  it('S3: Paiements 200+[] et Présences 500 => Paiements vides sans avertissement, erreur uniquement sur Présences', async () => {
    vi.spyOn(parentApi, 'getDashboard').mockResolvedValue({ students: [child1 as any] });
    vi.spyOn(parentApi, 'getPayments').mockResolvedValue({ student: child1, payments: [] });
    vi.spyOn(parentApi, 'getPresences').mockRejectedValue(new ApiError('Erreur serveur présences', 500));

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(screen.getByText("Aucun paiement.")).toBeTruthy();
    });
    // Aucun faux avertissement dans l'onglet Paiements
    expect(screen.queryByText(/Certaines données/i)).toBeNull();
    expect(screen.queryByText(/Impossible de charger les paiements/i)).toBeNull();
    expect(screen.queryByText(/Impossible de charger les présences/i)).toBeNull();

    // Basculer sur l'onglet Présences
    fireEvent.click(screen.getByRole('button', { name: /Présences/i }));

    await waitFor(() => {
      expect(screen.getByText("Impossible de charger les présences.")).toBeTruthy();
      expect(screen.getByRole('button', { name: /Réessayer/i })).toBeTruthy();
    });
    // Ne pas afficher "Aucun pointage." comme si la liste vide avait été confirmée
    expect(screen.queryByText("Aucun pointage.")).toBeNull();
  });

  it('S4: Paiements 500 et Présences 200+[] => Erreur uniquement sur Paiements, Présences vides sans erreur', async () => {
    vi.spyOn(parentApi, 'getDashboard').mockResolvedValue({ students: [child1 as any] });
    vi.spyOn(parentApi, 'getPayments').mockRejectedValue(new ApiError('Erreur serveur paiements', 500));
    vi.spyOn(parentApi, 'getPresences').mockResolvedValue({ presences: [] });

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(screen.getByText("Impossible de charger les paiements.")).toBeTruthy();
      expect(screen.getByRole('button', { name: /Réessayer/i })).toBeTruthy();
    });
    expect(screen.queryByText("Aucun paiement.")).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Présences/i }));

    await waitFor(() => {
      expect(screen.getByText("Aucun pointage.")).toBeTruthy();
    });
    expect(screen.queryByText(/Impossible de charger/i)).toBeNull();
    expect(screen.queryByText(/Certaines données/i)).toBeNull();
  });

  it('S5: Paiements 500 et Présences 500 => Deux erreurs affichées, aucun faux état vide', async () => {
    vi.spyOn(parentApi, 'getDashboard').mockResolvedValue({ students: [child1 as any] });
    vi.spyOn(parentApi, 'getPayments').mockRejectedValue(new ApiError('Erreur serveur paiements', 500));
    vi.spyOn(parentApi, 'getPresences').mockRejectedValue(new ApiError('Erreur serveur présences', 500));

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(screen.getByText(/Impossible de charger l'historique/i)).toBeTruthy();
      expect(screen.getByText(/Impossible de charger les paiements/i)).toBeTruthy();
      expect(screen.getByText(/Impossible de charger les présences/i)).toBeTruthy();
      expect(screen.getByRole('button', { name: /Réessayer/i })).toBeTruthy();
    });

    expect(screen.queryByText("Aucun paiement.")).toBeNull();
    expect(screen.queryByText("Aucun pointage.")).toBeNull();
  });

  it('S6: Succès partiel Paiements + Succès Présences => Données valides conservées, avertissement Paiements uniquement', async () => {
    vi.spyOn(parentApi, 'getDashboard').mockResolvedValue({ students: [child1 as any, child2 as any] });
    vi.spyOn(parentApi, 'getPayments')
      .mockResolvedValueOnce({ student: child1, payments: [payment1] })
      .mockRejectedValueOnce(new ApiError('Erreur élève 2', 500));
    vi.spyOn(parentApi, 'getPresences')
      .mockResolvedValueOnce({ presences: [presence1] })
      .mockResolvedValueOnce({ presences: [{ ...presence1, id: 'pres-2', student_id: 'c-2', heure: '09:10' }] });

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(screen.getByText("25 000 FCFA")).toBeTruthy();
      expect(screen.getByText(/paiement sont indisponibles/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Présences/i }));

    await waitFor(() => {
      expect(screen.getByText("08:05")).toBeTruthy();
      expect(screen.getByText("09:10")).toBeTruthy();
    });
    expect(screen.queryByText(/paiement sont indisponibles/i)).toBeNull();
    expect(screen.queryByText(/Certaines données/i)).toBeNull();
  });

  it('S7: Succès Paiements + Succès partiel Présences => Avertissement Présences uniquement', async () => {
    vi.spyOn(parentApi, 'getDashboard').mockResolvedValue({ students: [child1 as any, child2 as any] });
    vi.spyOn(parentApi, 'getPayments')
      .mockResolvedValueOnce({ student: child1, payments: [payment1] })
      .mockResolvedValueOnce({ student: child2, payments: [{ ...payment1, id: 'pay-2', montant: 30000 }] });
    vi.spyOn(parentApi, 'getPresences')
      .mockResolvedValueOnce({ presences: [presence1] })
      .mockRejectedValueOnce(new ApiError('Erreur présences élève 2', 500));

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(screen.getByText("25 000 FCFA")).toBeTruthy();
      expect(screen.getByText("30 000 FCFA")).toBeTruthy();
    });
    // Aucun avertissement sur l'onglet Paiements
    expect(screen.queryByText(/Certaines données/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Présences/i }));

    await waitFor(() => {
      expect(screen.getByText("08:05")).toBeTruthy();
      expect(screen.getByText(/présence sont indisponibles/i)).toBeTruthy();
    });
  });

  it('S8: Aucun enfant actif => "Aucun enfant rattaché" sans appel individuel payments/presences', async () => {
    vi.spyOn(parentApi, 'getDashboard').mockResolvedValue({ students: [] });
    const paySpy = vi.spyOn(parentApi, 'getPayments');
    const presSpy = vi.spyOn(parentApi, 'getPresences');

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(screen.getByText("Aucun enfant rattaché")).toBeTruthy();
    });
    expect(paySpy).not.toHaveBeenCalled();
    expect(presSpy).not.toHaveBeenCalled();
  });

  it('S9: Réponse tardive après changement de compte => L’ancienne réponse est ignorée', async () => {
    let resolveSlowPayments: (val: any) => void = () => {};
    const slowPaymentsPromise = new Promise((resolve) => { resolveSlowPayments = resolve; });

    vi.spyOn(parentApi, 'getDashboard')
      .mockResolvedValueOnce({ students: [child1 as any] })
      .mockResolvedValueOnce({ students: [child2 as any] });

    vi.spyOn(parentApi, 'getPayments')
      .mockImplementationOnce(() => slowPaymentsPromise as any)
      .mockResolvedValueOnce({
        student: child2,
        payments: [{ id: 'pay-2', date: '2026-11-25T10:00:00.000Z', montant: 40000, recu: 'REC-002' }]
      });

    vi.spyOn(parentApi, 'getPresences').mockResolvedValue({ presences: [] });

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(parentApi.getPayments).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      useStore.setState({
        user: { id: 'parent-2', nom: 'Autre Parent', role: 'parent', schoolSlug: 'test' } as any
      });
    });

    await waitFor(() => {
      expect(screen.getByText("Marie DOSSOU")).toBeTruthy();
      expect(screen.getByText("40 000 FCFA")).toBeTruthy();
    });

    // Maintenant la requête lente de l'ancien parent arrive en retard
    await act(async () => {
      resolveSlowPayments({
        student: child1,
        payments: [payment1]
      });
    });

    // Les données de l'ancien compte restent ignorées
    expect(screen.queryByText("Jean Paul DOSSOU")).toBeNull();
    expect(screen.queryByText("25 000 FCFA")).toBeNull();
    expect(screen.getByText("Marie DOSSOU")).toBeTruthy();
    expect(screen.getByText("40 000 FCFA")).toBeTruthy();
  });

  it('S10: Réponse tardive après déconnexion => Aucune donnée privée restaurée', async () => {
    let resolveSlowDash: (val: any) => void = () => {};
    const slowDashPromise = new Promise((resolve) => { resolveSlowDash = resolve; });

    vi.spyOn(parentApi, 'getDashboard').mockImplementationOnce(() => slowDashPromise as any);
    const paySpy = vi.spyOn(parentApi, 'getPayments').mockResolvedValue({ student: child1, payments: [payment1] });

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(parentApi.getDashboard).toHaveBeenCalledTimes(1);
    });

    // Déconnexion immédiate
    await act(async () => {
      useStore.setState({ user: null });
    });

    // La réponse lente de getDashboard arrive après la déconnexion
    await act(async () => {
      resolveSlowDash({ students: [child1 as any] });
    });

    expect(screen.queryByText("Jean Paul DOSSOU")).toBeNull();
    expect(screen.queryByText("25 000 FCFA")).toBeNull();
    expect(paySpy).not.toHaveBeenCalled();
  });

  it('S11: Échec Présences puis Réessayer => Rechargement ciblé sans perte des données Paiements déjà chargées', async () => {
    vi.spyOn(parentApi, 'getDashboard').mockResolvedValue({ students: [child1 as any] });
    const paySpy = vi.spyOn(parentApi, 'getPayments').mockResolvedValue({
      student: child1,
      payments: [payment1]
    });
    const presSpy = vi.spyOn(parentApi, 'getPresences')
      .mockRejectedValueOnce(new ApiError('Timeout présences', 500))
      .mockResolvedValueOnce({ presences: [presence1] });

    render(<ParentHistorique />);

    // Paiements bien chargés
    await waitFor(() => {
      expect(screen.getByText("25 000 FCFA")).toBeTruthy();
    });

    // Basculer sur Présences -> erreur + bouton Réessayer
    fireEvent.click(screen.getByRole('button', { name: /Présences/i }));
    await waitFor(() => {
      expect(screen.getByText("Impossible de charger les présences.")).toBeTruthy();
    });

    // Cliquer sur Réessayer dans l'onglet Présences
    fireEvent.click(screen.getByRole('button', { name: /Réessayer/i }));

    await waitFor(() => {
      expect(screen.getByText("08:05")).toBeTruthy();
    });
    expect(presSpy).toHaveBeenCalledTimes(2);
    expect(paySpy).toHaveBeenCalledTimes(1);

    // Revenir sur Paiements -> les paiements valides n'ont pas été perdus
    fireEvent.click(screen.getByRole('button', { name: /Paiements/i }));
    await waitFor(() => {
      expect(screen.getByText("25 000 FCFA")).toBeTruthy();
    });
  });

  it('S12: Parent révoqué / accès refusé (403) => Aucune donnée protégée affichée', async () => {
    vi.spyOn(parentApi, 'getDashboard').mockResolvedValue({ students: [child1 as any] });
    vi.spyOn(parentApi, 'getPayments').mockRejectedValue(new ApiError('Accès refusé ou enfant non lié.', 403, 'FORBIDDEN'));
    vi.spyOn(parentApi, 'getPresences').mockRejectedValue(new ApiError('Accès refusé ou enfant non lié.', 403, 'FORBIDDEN'));

    render(<ParentHistorique />);

    await waitFor(() => {
      expect(screen.getByText(/Impossible de charger l'historique/i)).toBeTruthy();
      expect(screen.getByText(/Accès refusé ou enfant non lié/i)).toBeTruthy();
    });

    expect(screen.queryByText("25 000 FCFA")).toBeNull();
    expect(screen.queryByText("08:05")).toBeNull();
    expect(screen.queryByText("Aucun paiement.")).toBeNull();
  });
});
