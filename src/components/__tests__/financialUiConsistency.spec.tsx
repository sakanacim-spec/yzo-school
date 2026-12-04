// src/components/__tests__/financialUiConsistency.spec.tsx
import React from 'react';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { t } from '../../i18n';
import { useStore } from '../../store/useStore';
import Students from '../Students';
import { computeAnalyticsStatusSummary } from '../Analytics';
import { Reports, getReportStudentFinancialBadges } from '../Reports';

const sampleStudents = [
  {
    id: 'st-unpaid',
    nom: 'KOFFI',
    prenom: 'Amina',
    classe: 'CM2',
    cycle: 'Primaire' as const,
    telephone: '+2290141200001',
    sexe: 'F' as const,
    redoublant: false,
    ecolage: 80000,
    dejaPaye: 0,
    restant: 80000,
    recu: '',
    status: 'Non payé' as const,
    paiements: [],
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
  },
  {
    id: 'st-partial-under-70',
    nom: 'DOSSOU',
    prenom: 'Jean Paul',
    classe: 'CM2',
    cycle: 'Primaire' as const,
    telephone: '+2290141200002',
    sexe: 'M' as const,
    redoublant: false,
    ecolage: 80000,
    dejaPaye: 50000,
    restant: 30000,
    recu: '',
    status: 'Partiel' as const,
    paiements: [],
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
  },
  {
    id: 'st-partial-70',
    nom: 'MENSAH',
    prenom: 'Luc',
    classe: 'CM2',
    cycle: 'Primaire' as const,
    telephone: '+2290141200003',
    sexe: 'M' as const,
    redoublant: false,
    ecolage: 80000,
    dejaPaye: 56000,
    restant: 24000,
    recu: '',
    status: 'Partiel' as const,
    paiements: [],
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
  },
  {
    id: 'st-settled',
    nom: 'AGBO',
    prenom: 'Clara',
    classe: 'CM2',
    cycle: 'Primaire' as const,
    telephone: '+2290141200004',
    sexe: 'F' as const,
    redoublant: false,
    ecolage: 80000,
    dejaPaye: 80000,
    restant: 0,
    recu: '',
    status: 'Soldé' as const,
    paiements: [],
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
  },
  {
    id: 'st-exempt',
    nom: 'TOSSA',
    prenom: 'Bourse',
    classe: 'CM2',
    cycle: 'Primaire' as const,
    telephone: '+2290141200005',
    sexe: 'F' as const,
    redoublant: false,
    ecolage: 0,
    dejaPaye: 0,
    restant: 0,
    recu: '',
    status: 'Soldé' as const,
    paiements: [],
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
  },
];

describe('CORRECTIFS P2 — Libellés FR, Analytics et Reports', () => {
  beforeEach(() => {
    cleanup();
    useStore.setState({
      language: 'fr',
      currency: 'FCFA',
      students: sampleStudents as any,
      classes: [{ name: 'CM2', cycle: 'Primaire', ecolage: 80000, active: true }] as any,
      settings: {
        ...useStore.getState().settings,
        seuilDeuxiemeTranche: 70,
        nomEcole: 'École Pilote Test',
        schoolName: 'École Pilote Test',
      },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('P2-1: Traduction fr.ts students.statusUnpaid vaut "Non payé" tout en préservant "Non soldé" pour payments.statusUnsettled', () => {
    expect(t('fr', 'students.statusPaid')).toBe('Soldé');
    expect(t('fr', 'students.statusPartial')).toBe('Partiel');
    expect(t('fr', 'students.statusUnpaid')).toBe('Non payé');
    expect(t('fr', 'payments.statusUnsettled')).toBe('Non soldé');
  });

  it('P2-1: Students.tsx affiche "Non payé" pour 0 / 80 000 et préserve "Non soldé" pour le filtre restant > 0', () => {
    render(<Students />);

    expect(screen.getByText('Non payé')).toBeTruthy();
    expect(screen.getAllByText('Partiel').length).toBe(2);
    expect(screen.getAllByText(/Soldé/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('option', { name: 'Non soldé' })).toBeTruthy();
  });

  it('P2-2: Analytics.tsx regroupe uniquement sous Soldé / Partiel / Non payé et conserve le seuil 70 % comme indicateur distinct', () => {
    const summary = computeAnalyticsStatusSummary(sampleStudents, 70);

    expect(summary.counts).toEqual({
      solde: 2,   // 80 000 / 80 000 + 0 / 0
      partiel: 2, // 50 000 / 80 000 + 56 000 / 80 000
      nonPaye: 1, // 0 / 80 000
    });
    expect(summary.seuilAtteintPartiels).toBe(1); // seul 56 000 / 80 000 atteint >= 70%
    expect(summary.distribution.map((d) => ({ name: d.name, value: d.value }))).toEqual([
      { name: 'Soldé', value: 2 },
      { name: 'Partiel', value: 2 },
      { name: 'Non payé', value: 1 },
    ]);
  });

  it('P2-2: Reports badges appliquent les statuts officiels sur les 5 cas de référence et isolent le seuil 70 %', () => {
    expect(getReportStudentFinancialBadges({ dejaPaye: 0, ecolage: 80000 }, 70)).toEqual({
      status: 'Non payé',
      seuilAtteint: false,
    });
    expect(getReportStudentFinancialBadges({ dejaPaye: 50000, ecolage: 80000 }, 70)).toEqual({
      status: 'Partiel',
      seuilAtteint: false,
    });
    expect(getReportStudentFinancialBadges({ dejaPaye: 56000, ecolage: 80000 }, 70)).toEqual({
      status: 'Partiel',
      seuilAtteint: true,
    });
    expect(getReportStudentFinancialBadges({ dejaPaye: 80000, ecolage: 80000 }, 70)).toEqual({
      status: 'Soldé',
      seuilAtteint: false,
    });
    expect(getReportStudentFinancialBadges({ dejaPaye: 0, ecolage: 0 }, 70)).toEqual({
      status: 'Soldé',
      seuilAtteint: false,
    });
  });

  it('P2-2: Reports.tsx affiche Non payé, Partiel (avec badge distinct ≥ 70% pour 56 000) et Soldé', () => {
    render(<Reports />);

    const classSelect = screen.getByRole('combobox');
    fireEvent.change(classSelect, { target: { value: 'CM2' } });

    expect(screen.getByText('Non payé')).toBeTruthy();
    expect(screen.getAllByText('Partiel').length).toBe(2);
    expect(screen.getByText('≥ 70%')).toBeTruthy();
    expect(screen.getAllByText('Soldé').length).toBeGreaterThanOrEqual(2);
  });

  it('P2-I18N: Les 9 langues possèdent les statuts financiers scolaires, overpaymentNoticed et thresholdIndicator sans traduction commerciale', () => {
    const languages = ['fr', 'en', 'es', 'de', 'it', 'pt', 'ar', 'ru', 'zh'] as const;
    const forbiddenCommercial = ['Unsold', 'Sale', 'Sin vender', 'Venta', 'Unverkauft', 'Verkauf', 'Invenduto', 'Vendita', 'Não vendido', 'Venda', 'غير مباع', 'بيع', 'Непроданный', 'Продажа', '未售出', '支付'];

    for (const lang of languages) {
      const paid = t(lang, 'students.statusPaid');
      const partial = t(lang, 'students.statusPartial');
      const unpaid = t(lang, 'students.statusUnpaid');
      const unsettled = t(lang, 'payments.statusUnsettled');
      const overpayment = t(lang, 'parentDashboard.overpaymentNoticed', { amount: '20 000 FCFA' });
      const threshold = t(lang, 'analytics.thresholdIndicator', { threshold: 70 });

      expect(paid).toBeTruthy();
      expect(partial).toBeTruthy();
      expect(unpaid).toBeTruthy();
      expect(unsettled).toBeTruthy();
      expect(unsettled).not.toBe(unpaid);
      expect(overpayment).toContain('20 000 FCFA');
      expect(overpayment).not.toContain('{amount}');
      expect(threshold).toContain('70');
      expect(threshold).not.toContain('{threshold}');

      for (const bad of forbiddenCommercial) {
        expect(paid).not.toBe(bad);
        expect(unpaid).not.toBe(bad);
        expect(unsettled).not.toBe(bad);
      }
    }

    // Vérification explicite arabe (Unicode RTL)
    expect(t('ar', 'students.statusUnpaid')).toBe('غير مدفوع');
    expect(t('ar', 'students.statusPaid')).toBe('مدفوع بالكامل');
    expect(t('ar', 'parentDashboard.overpaymentNoticed', { amount: '20 000 FCFA' })).toContain('20 000 FCFA');
  });
});
