const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');

process.env.SUPABASE_URL = 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test_service_role_key_for_isolated_unit_tests';
process.env.JWT_SECRET = 'test_secret_for_parent_presences_unit_tests_32_chars';
process.env.AI_QUOTA_HASH_SECRET = 'test_ai_quota_hash_secret_min_32_chars_ok';
process.env.PASSWORD_RESET_OTP_SECRET = 'test_otp_secret_for_parent_presences_32_chars';

const { supabase } = require('../utils/supabase');
const { getPresences } = require('../controllers/parentController');
const app = require('../server');

describe('parentController.getPresences — isolated unit & security tests', () => {
    let req;
    let res;
    let originalFrom;
    let originalRpc;
    let queriedTables;

    beforeEach(() => {
        originalFrom = supabase.from;
        originalRpc = supabase.rpc;
        queriedTables = [];

        req = {
            user: { id: 'parent-1', role: 'parent', schoolSlug: 'test' },
            params: { studentId: 'student-1' }
        };

        res = {
            statusCode: 200,
            responseData: null,
            responseCount: 0,
            status(code) {
                this.statusCode = code;
                return this;
            },
            json(data) {
                this.responseCount += 1;
                this.responseData = data;
                return this;
            }
        };
    });

    afterEach(() => {
        supabase.from = originalFrom;
        supabase.rpc = originalRpc;
    });

    function setupSupabaseMock({
        linked = true,
        linkError = null,
        globalMapping = [{ student_local_id: 'student-1', student_global_id: 'global-1' }],
        parentChildLinks = [{ student_global_id: 'global-1', first_linked_at: new Date().toISOString(), current_link_active: true }],
        paidSubscriptions = [{ student_global_id: 'global-1' }],
        presencesData = [],
        presencesError = null,
        throwOnPresences = null
    } = {}) {
        supabase.rpc = async () => ({ data: paidSubscriptions, error: null });

        supabase.from = (table) => {
            queriedTables.push(table);
            const state = {
                eqFilters: {},
                inFilters: {}
            };

            const builder = {
                select: () => builder,
                eq: (col, val) => {
                    state.eqFilters[col] = val;
                    return builder;
                },
                in: (col, vals) => {
                    state.inFilters[col] = vals;
                    return builder;
                },
                order: () => builder,
                limit: () => builder,
                single: async () => {
                    if (table.startsWith('parent_student_')) {
                        if (linkError) return { data: null, error: linkError };
                        return linked
                            ? { data: { student_id: req.params.studentId }, error: null }
                            : { data: null, error: { code: 'PGRST116', message: 'Not found' } };
                    }
                    return { data: null, error: null };
                },
                then: (resolve, reject) => {
                    if (table === 'student_global_mappings') {
                        return resolve({ data: globalMapping, error: null });
                    }
                    if (table === 'parent_child_links') {
                        return resolve({ data: parentChildLinks, error: null });
                    }
                    if (table.startsWith('presences_')) {
                        if (throwOnPresences) {
                            return Promise.reject(throwOnPresences).then(resolve, reject);
                        }
                        return resolve({ data: presencesData, error: presencesError });
                    }
                    return resolve({ data: [], error: null });
                }
            };
            return builder;
        };
    }

    it('1. returns HTTP 200 with presences array when authorized parent has presence records', async () => {
        const expectedPresences = [
            { id: 'p-1', student_id: 'student-1', date: '2026-11-20', heure: '08:05', statut: 'present' },
            { id: 'p-2', student_id: 'student-1', date: '2026-11-19', heure: '08:15', statut: 'retard' }
        ];
        setupSupabaseMock({ presencesData: expectedPresences });

        await getPresences(req, res);

        assert.equal(res.statusCode, 200);
        assert.equal(res.responseCount, 1);
        assert.deepEqual(res.responseData, { presences: expectedPresences });
        assert.ok(queriedTables.includes('parent_student_test'));
        assert.ok(queriedTables.includes('presences_test'));
    });

    it('2. returns HTTP 200 with presences: [] when authorized parent has no presence records (empty & null)', async () => {
        setupSupabaseMock({ presencesData: [] });
        await getPresences(req, res);

        assert.equal(res.statusCode, 200);
        assert.equal(res.responseCount, 1);
        assert.deepEqual(res.responseData, { presences: [] });

        // Reset response counter and test null data
        res.responseCount = 0;
        res.responseData = null;
        setupSupabaseMock({ presencesData: null });
        await getPresences(req, res);

        assert.equal(res.statusCode, 200);
        assert.equal(res.responseCount, 1);
        assert.deepEqual(res.responseData, { presences: [] });
    });

    it('3. returns HTTP 403 when schoolSlug is missing or parent is not linked to the student', async () => {
        req.user = { id: 'parent-1', role: 'parent' };
        setupSupabaseMock();
        await getPresences(req, res);

        assert.equal(res.statusCode, 403);
        assert.equal(res.responseCount, 1);
        assert.equal(queriedTables.length, 0);

        req.user = { id: 'parent-1', role: 'parent', schoolSlug: 'test' };
        res.statusCode = 200;
        res.responseCount = 0;
        setupSupabaseMock({ linked: false });
        await getPresences(req, res);

        assert.equal(res.statusCode, 403);
        assert.equal(res.responseCount, 1);
        assert.ok(!queriedTables.includes('presences_test'));
    });

    it('4. preserves Parent Pack enforcement (403 PACK_SUSPENDED when suspended or link revoked)', async () => {
        setupSupabaseMock({
            parentChildLinks: [{
                student_global_id: 'global-1',
                first_linked_at: '2020-01-01T00:00:00.000Z',
                current_link_active: true
            }],
            paidSubscriptions: []
        });

        await getPresences(req, res);

        assert.equal(res.statusCode, 403);
        assert.equal(res.responseCount, 1);
        assert.equal(res.responseData.code, 'PACK_SUSPENDED');
        assert.ok(!queriedTables.includes('presences_test'));

        res.statusCode = 200;
        res.responseCount = 0;
        setupSupabaseMock({
            parentChildLinks: [],
            paidSubscriptions: [{ student_global_id: 'global-1' }]
        });

        await getPresences(req, res);

        assert.equal(res.statusCode, 403);
        assert.equal(res.responseCount, 1);
        assert.equal(res.responseData.code, 'PACK_SUSPENDED');
        assert.ok(!queriedTables.includes('presences_test'));
    });

    it('5. returns controlled HTTP 500 without SQL leakage when presences table is missing (42P01)', async () => {
        setupSupabaseMock({
            presencesData: null,
            presencesError: { code: '42P01', message: 'relation "presences_test" does not exist' }
        });

        await getPresences(req, res);

        assert.equal(res.statusCode, 500);
        assert.equal(res.responseCount, 1);
        assert.ok(res.responseData.error.includes('table des présences'));
        assert.ok(!res.responseData.error.includes('42P01'));
        assert.ok(!res.responseData.error.includes('presences_test'));
        assert.ok(!res.responseData.error.includes('relation'));
    });

    it('6. returns controlled generic HTTP 500 on other Supabase errors without exposing raw DB message', async () => {
        setupSupabaseMock({
            presencesData: null,
            presencesError: { code: 'XX000', message: 'internal pg_catalog.pg_class failure on presences_test' }
        });

        await getPresences(req, res);

        assert.equal(res.statusCode, 500);
        assert.equal(res.responseCount, 1);
        assert.equal(res.responseData.error, 'Erreur interne.');
        assert.ok(!res.responseData.error.includes('pg_catalog'));
        assert.ok(!res.responseData.error.includes('presences_test'));
    });

    it('7. never exposes err.message when an exception contains sensitive SQL details', async () => {
        const sensitiveSqlError = new Error('SELECT * FROM students_test WHERE id = 1; column "secret_note" does not exist');
        setupSupabaseMock({ throwOnPresences: sensitiveSqlError });

        await getPresences(req, res);

        assert.equal(res.statusCode, 500);
        assert.equal(res.responseCount, 1);
        assert.deepEqual(res.responseData, { error: 'Erreur interne.' });
        assert.ok(!JSON.stringify(res.responseData).includes('SELECT'));
        assert.ok(!JSON.stringify(res.responseData).includes('students_test'));
        assert.ok(!JSON.stringify(res.responseData).includes('secret_note'));
    });

    it('8. never leaks a fake secret from an exception or Supabase error in JSON response or captured logs', async () => {
        const fakeSecret = 'FAKE_TEST_SECRET_DO_NOT_LEAK_987654321';
        const capturedLogs = [];
        const origError = console.error;
        const origWarn = console.warn;
        const origLog = console.log;

        console.error = (...args) => { capturedLogs.push(args.map(a => String(typeof a === 'object' ? JSON.stringify(a) : a)).join(' ')); };
        console.warn = (...args) => { capturedLogs.push(args.map(a => String(typeof a === 'object' ? JSON.stringify(a) : a)).join(' ')); };
        console.log = (...args) => { capturedLogs.push(args.map(a => String(typeof a === 'object' ? JSON.stringify(a) : a)).join(' ')); };

        try {
            // Case A: exception with secret in err.message
            setupSupabaseMock({
                throwOnPresences: new Error(`Auth header Bearer ${fakeSecret} failed against postgres://user:${fakeSecret}@host`)
            });
            await getPresences(req, res);

            assert.equal(res.statusCode, 500);
            assert.equal(res.responseCount, 1);
            assert.deepEqual(res.responseData, { error: 'Erreur interne.' });

            // Case B: Supabase pErr containing secret in pErr.message / details
            res.statusCode = 200;
            res.responseCount = 0;
            res.responseData = null;
            setupSupabaseMock({
                presencesError: { code: 'PGRST301', message: `JWT secret mismatch: ${fakeSecret}`, details: fakeSecret }
            });
            await getPresences(req, res);

            assert.equal(res.statusCode, 500);
            assert.equal(res.responseCount, 1);
            assert.deepEqual(res.responseData, { error: 'Erreur interne.' });

            const allLogs = capturedLogs.join('\n');
            assert.ok(!allLogs.includes(fakeSecret), 'Secret must never appear in captured logs');
            assert.ok(!JSON.stringify(res.responseData).includes(fakeSecret), 'Secret must never appear in HTTP JSON');
        } finally {
            console.error = origError;
            console.warn = origWarn;
            console.log = origLog;
        }
    });

    it('9. sends exactly one HTTP response per request across nominal and HTTP router paths', async () => {
        const server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address();
        const baseUrl = `http://127.0.0.1:${port}`;

        try {
            const unauthRes = await fetch(`${baseUrl}/api/parent/presences/student-1`);
            assert.equal(unauthRes.status, 401);

            setupSupabaseMock({
                presencesData: [{ id: 'p-http-1', student_id: 'student-1', date: '2026-11-20', heure: '08:00', statut: 'present' }]
            });
            const token = jwt.sign(
                { id: 'parent-1', role: 'parent', schoolSlug: 'test', token_type: 'access' },
                process.env.JWT_SECRET,
                { algorithm: 'HS256' }
            );

            const authRes = await fetch(`${baseUrl}/api/parent/presences/student-1`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            assert.equal(authRes.status, 200);
            const body = await authRes.json();
            assert.deepEqual(body, {
                presences: [{ id: 'p-http-1', student_id: 'student-1', date: '2026-11-20', heure: '08:00', statut: 'present' }]
            });
        } finally {
            if (typeof server.closeAllConnections === 'function') {
                server.closeAllConnections();
            }
            await new Promise((resolve) => server.close(resolve));
        }
    });

    it('10. isolates queries strictly to req.user.schoolSlug (no cross-school access)', async () => {
        req.user = { id: 'parent-1', role: 'parent', schoolSlug: 'ecole_alpha' };
        setupSupabaseMock({ presencesData: [{ id: 'p-1' }] });

        await getPresences(req, res);

        assert.equal(res.statusCode, 200);
        assert.equal(res.responseCount, 1);
        assert.ok(queriedTables.includes('parent_student_ecole_alpha'));
        assert.ok(queriedTables.includes('presences_ecole_alpha'));
        assert.ok(!queriedTables.some(t => t.includes('test') || t.includes('ecole_beta')));
    });
});
