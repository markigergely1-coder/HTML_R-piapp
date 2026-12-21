/**
 * A Diagnosztika → Tesztek fül motorjának tesztjei.
 * A Firebase-függő modulokat lecseréljük, a tiszta (számítás / export) ön-teszteket
 * pedig ténylegesen lefuttatjuk itt is.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/lib/firebase', () => ({ app: {}, db: {}, auth: { currentUser: null }, googleProvider: {}, messaging: null, VAPID_KEY: 'x' }));
vi.mock('../../src/lib/auth.svelte', () => ({
  authState: { user: null, isAdmin: false, isEditor: false, loading: false },
  ADMIN_EMAILS: ['admin@example.com'],
  EDITOR_EMAILS: ['editor@example.com'],
}));
vi.mock('../../src/lib/logger', () => ({ logEvent: vi.fn() }));

const { TESTS, runSelfTest, groupTests, SkipError } = await import('../../src/lib/selfTests');

describe('ön-teszt lista', () => {
  it('legalább 40 teszt van', () => {
    expect(TESTS.length).toBeGreaterThanOrEqual(40);
  });

  it('az azonosítók egyediek', () => {
    const ids = TESTS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('minden tesztnek van csoportja, neve és leírása', () => {
    for (const t of TESTS) {
      expect(t.group, t.id).toBeTruthy();
      expect(t.name, t.id).toBeTruthy();
      expect(t.description.length, t.id).toBeGreaterThan(10);
    }
  });

  it('ami valódi push-t / emailt küld, az kézi (nem fut az "Összes"-sel)', () => {
    const sending = TESTS.filter((t) => /VALÓDI/.test(t.description));
    expect(sending.map((t) => t.id).sort()).toEqual(['fn-send-test-email', 'fn-send-test-push']);
    expect(sending.every((t) => t.manual)).toBe(true);
  });

  it('a csoportosítás megtartja a sorrendet és minden tesztet', () => {
    const groups = groupTests();
    expect(groups[0].group).toBe('Környezet');
    expect(groups.flatMap((g) => g.tests)).toHaveLength(TESTS.length);
  });
});

describe('runSelfTest', () => {
  const base = { id: 'x', group: 'g', name: 'n', description: 'leírás leírás' };

  it('siker → pass, részlettel és időméréssel', async () => {
    const r = await runSelfTest({ ...base, run: async () => 'minden ok' });
    expect(r).toMatchObject({ status: 'pass', detail: 'minden ok' });
    expect(r.ms).toBeGreaterThanOrEqual(0);
  });

  it('hiba → fail, a hibaüzenettel', async () => {
    const r = await runSelfTest({ ...base, run: async () => { throw new Error('elromlott'); } });
    expect(r).toMatchObject({ status: 'fail', detail: 'elromlott' });
  });

  it('SkipError → skip', async () => {
    const r = await runSelfTest({ ...base, run: async () => { throw new SkipError('nem értelmezhető'); } });
    expect(r).toMatchObject({ status: 'skip', detail: 'nem értelmezhető' });
  });

  it('időtúllépés → fail', async () => {
    const r = await runSelfTest({ ...base, run: () => new Promise(() => {}) }, 50);
    expect(r.status).toBe('fail');
    expect(r.detail).toMatch(/Időtúllépés/);
  });

  it('bejelentkezést igénylő teszt kijelentkezve kihagyásra kerül (nem hibára)', async () => {
    const t = TESTS.find((x) => x.id === 'auth-signed-in')!;
    expect((await runSelfTest(t)).status).toBe('skip');
  });

  it('admin teszt nem adminnak kihagyásra kerül', async () => {
    const t = TESTS.find((x) => x.id === 'db-invoices')!;
    expect((await runSelfTest(t)).status).toBe('skip');
  });
});

describe('a tiszta ön-tesztek itt is átmennek', () => {
  const PURE = ['logic-dates', 'logic-format', 'logic-accounting', 'logic-revolut', 'logic-cost', 'export-pdf', 'export-excel'];

  it.each(PURE)('%s', async (id) => {
    const t = TESTS.find((x) => x.id === id)!;
    const r = await runSelfTest(t);
    expect(r.status, r.detail).toBe('pass');
  });
});
