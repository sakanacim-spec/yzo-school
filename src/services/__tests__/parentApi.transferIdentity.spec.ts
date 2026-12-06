import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parentApi } from '../parentApi';
import { ApiError } from '../apiHelpers';

const res = (status: number, body: unknown) => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
});

describe('parentApi.transferIdentity (exécution réelle, fetch simulé)', () => {
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        localStorage.clear();
        fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        localStorage.clear();
        vi.unstubAllGlobals();
    });

    it('envoie un POST vers /api/students/transfer-identity avec le body exact et le jeton', async () => {
        localStorage.setItem('parent_token', 'tok-parent');
        fetchMock.mockResolvedValueOnce(res(200, { status: 'created' }));

        const out = await parentApi.transferIdentity('stu-001', 'global-abc-123');

        expect(out).toEqual({ status: 'created' });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0];
        expect(String(url).endsWith('/api/students/transfer-identity')).toBe(true);
        expect(init.method).toBe('POST');
        expect(JSON.parse(init.body)).toEqual({
            studentId: 'stu-001',
            target_student_global_id: 'global-abc-123',
        });
        expect(Object.keys(JSON.parse(init.body)).sort()).toEqual(['studentId', 'target_student_global_id']);
        expect(init.headers['Content-Type']).toBe('application/json');
        expect(init.headers.Authorization).toBe('Bearer tok-parent');
    });

    it("n'envoie pas d'en-tête Authorization sans jeton", async () => {
        fetchMock.mockResolvedValueOnce(res(200, { status: 'already_mapped' }));
        const out = await parentApi.transferIdentity('stu-001', 'global-abc-123');
        expect(out).toEqual({ status: 'already_mapped' });
        expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
    });

    it('rejette avec ApiError structurée en cas de 403 TARGET_NOT_OWNED', async () => {
        fetchMock.mockResolvedValueOnce(res(403, { error: 'TARGET_NOT_OWNED' }));
        await expect(parentApi.transferIdentity('stu-001', 'global-abc-123')).rejects.toSatisfy(
            (err: unknown) =>
                err instanceof ApiError &&
                err.status === 403 &&
                err.code === 'FORBIDDEN' &&
                err.error === 'TARGET_NOT_OWNED' &&
                err.details?.error === 'TARGET_NOT_OWNED'
        );
    });

    it('rejette avec ApiError structurée en cas de 409 IDENTITY_CONFLICT', async () => {
        fetchMock.mockResolvedValueOnce(res(409, { error: 'IDENTITY_CONFLICT' }));
        await expect(parentApi.transferIdentity('stu-001', 'global-abc-123')).rejects.toSatisfy(
            (err: unknown) =>
                err instanceof ApiError &&
                err.status === 409 &&
                err.error === 'IDENTITY_CONFLICT' &&
                err.details?.error === 'IDENTITY_CONFLICT'
        );
    });

    it('conserve les identifiants de transfert dans details pour 409 TRANSFER_REQUIRED sur linkStudent', async () => {
        fetchMock.mockResolvedValueOnce(
            res(409, {
                error: 'TRANSFER_REQUIRED',
                studentId: 'stu-001',
                target_student_global_id: 'global-abc-123',
            })
        );
        await expect(parentApi.linkStudent('stu-001')).rejects.toSatisfy(
            (err: unknown) =>
                err instanceof ApiError &&
                err.status === 409 &&
                err.error === 'TRANSFER_REQUIRED' &&
                err.details?.studentId === 'stu-001' &&
                err.details?.target_student_global_id === 'global-abc-123'
        );
    });

    it('assainit un message SQL technique en erreur HTTP 500', async () => {
        fetchMock.mockResolvedValueOnce(res(500, { error: 'relation "students_test" does not exist (42P01)' }));
        await expect(parentApi.transferIdentity('stu-001', 'global-abc-123')).rejects.toSatisfy(
            (err: unknown) =>
                err instanceof ApiError &&
                err.status === 500 &&
                !err.message.includes('42P01') &&
                !err.message.includes('students_test')
        );
    });

    it('rejette avec ApiError INVALID_JSON sur réponse non JSON', async () => {
        fetchMock.mockResolvedValueOnce({
            ok: false,
            status: 502,
            text: async () => '<html>502 Bad Gateway</html>',
        });
        await expect(parentApi.transferIdentity('stu-001', 'global-abc-123')).rejects.toSatisfy(
            (err: unknown) => err instanceof ApiError && err.status === 502 && err.code === 'INVALID_JSON'
        );
    });

    it('rejette avec ApiError UNAUTHORIZED sur HTTP 401', async () => {
        fetchMock.mockResolvedValueOnce(res(401, { error: 'Session expirée.' }));
        await expect(parentApi.transferIdentity('stu-001', 'global-abc-123')).rejects.toSatisfy(
            (err: unknown) => err instanceof ApiError && err.status === 401 && err.code === 'UNAUTHORIZED'
        );
    });

    it('propage une erreur réseau', async () => {
        fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        await expect(parentApi.transferIdentity('stu-001', 'global-abc-123')).rejects.toThrow('Failed to fetch');
    });
});
