import { ApiError, sanitizeErrorMessage } from '../services/apiHelpers';

export interface TransferPromptPayload {
    studentId: string;
    globalId: string;
}

export type LinkErrorOutcome =
    | { kind: 'transfer_required'; payload: TransferPromptPayload }
    | { kind: 'error'; message: string };

export interface TransferConfirmErrorOutcome {
    message: string;
    clearPrompt: boolean;
}

const TECHNICAL_CODES = new Set([
    'TRANSFER_REQUIRED',
    'TARGET_NOT_OWNED',
    'DESTINATION_NOT_OWNED',
    'IDENTITY_CONFLICT',
    'MAPPING_CONFLICT',
    'INVALID_PARAMETER',
    'INTERNAL_ERROR',
    'FEATURE_UNAVAILABLE',
    'FORBIDDEN',
    'UNAUTHORIZED',
    'INVALID_JSON',
]);

const MACHINE_CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,}$/;
const UNSAFE_RAW_TRACE_PATTERN = /\b(select|insert|update|delete)\b[\s\S]*\bfrom\b|\bstack\b|at\s+\S+\s*\(|failed to fetch|networkerror|aborterror/i;

function isPlainObject(value: unknown): value is Record<string, any> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isTechnicalOrUnsafeMessage(msg: string): boolean {
    return TECHNICAL_CODES.has(msg) || MACHINE_CODE_PATTERN.test(msg) || UNSAFE_RAW_TRACE_PATTERN.test(msg);
}

function extractErrorDetails(err: unknown): {
    details: Record<string, any> | undefined;
    code: string;
    status: number;
    isHttpError: boolean;
} {
    if (err instanceof ApiError) {
        const details = isPlainObject(err.details) ? err.details : undefined;
        const rawCode = details?.error ?? details?.code ?? err.error ?? err.message;
        return {
            details,
            code: typeof rawCode === 'string' ? rawCode.trim() : '',
            status: err.status,
            isHttpError: true,
        };
    }

    const obj = isPlainObject(err) ? err : undefined;
    const details = isPlainObject(obj?.details) ? obj.details : obj;
    const rawCode = details?.error ?? obj?.error ?? (err instanceof Error ? err.message : '');
    const status = typeof obj?.status === 'number' ? obj.status : 500;
    return {
        details,
        code: typeof rawCode === 'string' ? rawCode.trim() : '',
        status,
        isHttpError: typeof obj?.status === 'number',
    };
}

/**
 * Resolves a safe UI message from an ApiError or unknown error without exposing raw technical codes, stack traces, or SQL leaks.
 */
export function resolveSafeLinkDisplayError(err: unknown, fallbackMessage: string): string {
    if (err instanceof TypeError || (err instanceof Error && err.name === 'AbortError')) {
        return fallbackMessage;
    }

    const { code, status } = extractErrorDetails(err);
    if (!code || isTechnicalOrUnsafeMessage(code)) {
        return fallbackMessage;
    }
    if (err instanceof ApiError) {
        const clean = err.message ? sanitizeErrorMessage(err.message, status) : '';
        return !clean || isTechnicalOrUnsafeMessage(clean) ? fallbackMessage : clean;
    }
    const sanitized = sanitizeErrorMessage(code, status);
    return !sanitized || isTechnicalOrUnsafeMessage(sanitized) ? fallbackMessage : sanitized;
}

/**
 * Resolves errors from /api/students/link against the ApiError contract (metadata in err.details).
 * Opens the transfer confirmation prompt only on HTTP 409 TRANSFER_REQUIRED with non-empty string studentId and target_student_global_id.
 */
export function resolveLinkError(err: unknown, fallbackMessage: string): LinkErrorOutcome {
    const { details, code, status, isHttpError } = extractErrorDetails(err);

    if (code === 'TRANSFER_REQUIRED' && (!isHttpError || status === 409)) {
        const studentId = typeof details?.studentId === 'string' ? details.studentId.trim() : '';
        const globalId = typeof details?.target_student_global_id === 'string' ? details.target_student_global_id.trim() : '';
        if (studentId && globalId) {
            return {
                kind: 'transfer_required',
                payload: { studentId, globalId },
            };
        }
        return { kind: 'error', message: fallbackMessage };
    }

    return {
        kind: 'error',
        message: resolveSafeLinkDisplayError(err, fallbackMessage),
    };
}

/**
 * Resolves errors from /api/students/transfer-identity according to P25-T.4b authorization and conflict rules.
 */
export function resolveTransferConfirmError(err: unknown): TransferConfirmErrorOutcome {
    const { code, status } = extractErrorDetails(err);

    if (status === 401 || code === 'UNAUTHORIZED') {
        return {
            message: 'Session expirée ou invalide. Veuillez vous reconnecter.',
            clearPrompt: true,
        };
    }

    if (code === 'IDENTITY_CONFLICT' || code === 'MAPPING_CONFLICT' || status === 409) {
        return {
            message: "Conflit d'identité. Veuillez recommencer la recherche.",
            clearPrompt: true,
        };
    }

    if (code === 'TARGET_NOT_OWNED' || code === 'DESTINATION_NOT_OWNED' || status === 403) {
        return {
            message: "Vous n'avez pas l'autorisation de transférer cet enfant.",
            clearPrompt: true,
        };
    }

    return {
        message: 'Erreur lors du transfert. Veuillez réessayer.',
        clearPrompt: false,
    };
}
