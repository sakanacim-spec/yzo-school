import test, { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('LinkStudentModal et LinkStudent - P25-T.4b Transfer Frontend Implementation', () => {
    const modalPath = path.resolve(process.cwd(), 'src/components/LinkStudentModal.tsx');
    const linkPath = path.resolve(process.cwd(), 'src/components/LinkStudent.tsx');
    const helperPath = path.resolve(process.cwd(), 'src/utils/linkTransferError.ts');

    const modalSource = fs.readFileSync(modalPath, 'utf8');
    const linkSource = fs.readFileSync(linkPath, 'utf8');
    const helperSource = fs.readFileSync(helperPath, 'utf8');

    describe('Contrat ApiError partagé (linkTransferError.ts)', () => {
        it('1. Extrait TRANSFER_REQUIRED et les identifiants depuis err.details', () => {
            assert.ok(helperSource.includes('err instanceof ApiError'), 'Doit reconnaître ApiError');
            assert.ok(helperSource.includes('err.details'), 'Doit lire les métadonnées depuis err.details');
            assert.ok(helperSource.includes("code === 'TRANSFER_REQUIRED'"), "Doit intercepter 409 TRANSFER_REQUIRED");
            assert.ok(helperSource.includes('details?.studentId') && helperSource.includes('details?.target_student_global_id'), 'Doit exiger studentId et target_student_global_id');
        });

        it('2. Gère les erreurs 403/409 et masque les codes techniques', () => {
            assert.ok(helperSource.includes('IDENTITY_CONFLICT'), 'Doit traiter les conflits');
            assert.ok(helperSource.includes('TARGET_NOT_OWNED'), 'Doit gérer les erreurs de propriété');
            assert.ok(helperSource.includes('TECHNICAL_CODES'), 'Ne doit pas exposer de codes techniques bruts');
        });
    });

    describe('LinkStudentModal - Flux de Transfert', () => {
        it('1. Validation de TRANSFER_REQUIRED et confirmation affichée', () => {
            assert.ok(modalSource.includes('resolveLinkError'), 'Doit résoudre le contrat ApiError via resolveLinkError');
            assert.ok(modalSource.includes("outcome.kind === 'transfer_required'"), "Doit intercepter l'erreur 409 TRANSFER_REQUIRED");
            assert.ok(modalSource.includes('setTransferPrompt(outcome.payload)'), "Doit alimenter l'état avec les identifiants requis");
            assert.ok(modalSource.includes("Enfant déjà reconnu"), "Doit afficher le message de l'UI");
        });

        it('2. Annulation -> aucun appel', () => {
            assert.ok(modalSource.includes("handleTransferCancel"), "La méthode d'annulation doit exister");
            assert.ok(modalSource.includes("setTransferPrompt(null)"), "L'annulation doit purger l'état");
        });

        it('3. Confirmation -> body exact', () => {
            assert.ok(modalSource.includes("parentApi.transferIdentity(transferPrompt.studentId, transferPrompt.globalId)"), "Doit appeler la bonne API avec les bons champs de la modale");
        });

        it('4. Double clic protégé', () => {
            assert.ok(modalSource.includes("if (!transferPrompt || isTransferring) return;"), "Protection initiale");
            assert.ok(modalSource.includes("setIsTransferring(true)"), "Doit activer le verrou");
            assert.ok(modalSource.includes("disabled={isTransferring}"), "Le bouton doit être verrouillé");
        });

        it('5. Succès et comportements existants', () => {
            assert.ok(modalSource.includes("res.status === 'created' || res.status === 'already_mapped'"), "Doit accepter 'created' ou 'already_mapped'");
            assert.ok(modalSource.includes("onSuccess()"), "Doit appeler le callback success");
        });

        it('6. Erreurs (Network, conflit, cible non possédée)', () => {
            assert.ok(modalSource.includes('resolveTransferConfirmError'), 'Doit déléguer le traitement 403/409 à resolveTransferConfirmError');
            assert.ok(modalSource.includes('outcome.clearPrompt'), 'Doit purger le prompt en cas de conflit ou refus');
        });
    });

    describe('LinkStudent - Flux de Transfert', () => {
        it('1. Utilise les mêmes logiques de transfert ApiError', () => {
            assert.ok(linkSource.includes('resolveLinkError'));
            assert.ok(linkSource.includes("outcome.kind === 'transfer_required'"));
            assert.ok(linkSource.includes('setTransferPrompt(outcome.payload)'));
            assert.ok(linkSource.includes('resolveTransferConfirmError'));
            assert.ok(linkSource.includes("parentApi.transferIdentity("));
            assert.ok(linkSource.includes("Enfant déjà reconnu"));
        });
    });

    describe('parentApi.ts - Endpoint de Transfert', () => {
        it('1. Présence de la méthode transferIdentity', () => {
            const apiPath = path.resolve(process.cwd(), 'src/services/parentApi.ts');
            const apiSource = fs.readFileSync(apiPath, 'utf8');
            assert.ok(apiSource.includes("transferIdentity: async (studentId: string, target_student_global_id: string)"));
            assert.ok(apiSource.includes("fetch(`${API_URL}/students/transfer-identity`"));
            assert.ok(apiSource.includes("method: 'POST'"));
        });
    });
});
