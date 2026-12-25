/**
 * Az app adatbázis-rétege (src/lib/firestore.ts) a Firestore emulátoron,
 * VALÓDI security rules mellett. Minden teszt egy adott szerepkör nevében fut
 * (tag / szerkesztő / admin), így a jogosultságok is ellenőrizve vannak.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, collection, type Firestore } from 'firebase/firestore';
import { createEnv, dbFor, seed, type Role } from './helpers';

// A src/lib/firebase.ts helyett az emulátoros adatbázist adjuk az appnak.
vi.mock('../../src/lib/firebase', () => ({
  get db() {
    return (globalThis as { __TEST_DB__?: Firestore }).__TEST_DB__;
  },
  app: {},
  auth: { currentUser: null },
  googleProvider: {},
  messaging: null,
  VAPID_KEY: undefined,
}));

import * as fs from '../../src/lib/firestore';
import { invalidateAll } from '../../src/lib/cache';

let env: RulesTestEnvironment;

/** Innentől a megadott szerepkör nevében fut az app kódja. */
function actAs(role: Role) {
  (globalThis as { __TEST_DB__?: Firestore }).__TEST_DB__ = dbFor(env, role);
}

async function allDocs(coll: string) {
  let out: Record<string, unknown>[] = [];
  await seed(env, async (db) => {
    const snap = await getDocs(collection(db, coll));
    out = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  });
  return out;
}

beforeAll(async () => {
  env = await createEnv();
});
afterAll(async () => {
  await env?.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
  invalidateAll();
});

const D1 = '2026-05-12';
const D2 = '2026-05-19';
const att = (name: string, status: 'Yes' | 'No', date = D1, mode: string | undefined = 'valós') =>
  mode === undefined ? { name, status, event_date: date } : { name, status, event_date: date, mode };

async function seedAttendance(rows: Record<string, unknown>[]) {
  await seed(env, async (db) => {
    let i = 0;
    for (const r of rows) await setDoc(doc(db, `attendance_records/seed${i++}`), r);
  });
}

// ═════════════════════════════════════════════════════════════════
describe('jelenlét lekérdezések', () => {
  beforeEach(() => actAs('anon'));

  it('getAttendeesByDates: Yes mínusz No, teszt mód nélkül, magyar ábécérendben', async () => {
    await seedAttendance([
      att('Zoli', 'Yes'), att('Ádám', 'Yes'), att('Éva', 'Yes'),
      att('Béla', 'Yes'), att('Béla', 'No'), // lemondta
      att('Teszt', 'Yes', D1, 'teszt'),
      att('  Cili  ', 'Yes'), // szóközzel mentett név
      att('Dani', 'Yes', D2),
    ]);
    const map = await fs.getAttendeesByDates([D1, D2, '2026-05-26']);
    expect(map.get(D1)).toEqual(['Ádám', 'Cili', 'Éva', 'Zoli']);
    expect(map.get(D2)).toEqual(['Dani']);
    expect(map.get('2026-05-26')).toEqual([]);
  });

  it('getAttendeesByDates: üres listára üres eredmény (nincs lekérdezés)', async () => {
    expect((await fs.getAttendeesByDates([])).size).toBe(0);
  });

  it('getAttendanceForDate', async () => {
    await seedAttendance([att('Anna', 'Yes'), att('Béla', 'No')]);
    expect(await fs.getAttendanceForDate(D1)).toEqual(['Anna']);
  });

  it('getAllAttendanceRecords: teszt módot és üres neveket kihagy, trim-el', async () => {
    await seedAttendance([att(' Anna ', 'Yes'), att('', 'Yes'), att('T', 'Yes', D1, 'teszt'), att('Régi', 'Yes', D1, undefined)]);
    const recs = await fs.getAllAttendanceRecords();
    expect(recs.map((r) => r.name).sort()).toEqual(['Anna', 'Régi']);
    expect(recs.find((r) => r.name === 'Régi')!.mode).toBe('valós'); // mode nélküli = valós
  });

  it('getAttendanceForPlayer: a játékos összes rekordja', async () => {
    await seedAttendance([att('Anna', 'Yes', D1), att('Anna', 'No', D2), att('Béla', 'Yes', D1)]);
    const recs = await fs.getAttendanceForPlayer('Anna');
    expect(recs.map((r) => `${r.event_date}:${r.status}`).sort()).toEqual([`${D1}:Yes`, `${D2}:No`]);
  });

  it('getAttendanceForPlayer: "Flóra Takács" és "Flóra" ugyanaz a személy', async () => {
    await seedAttendance([att('Flóra', 'Yes', D1), att('flóra takács', 'Yes', D2)]);
    expect(await fs.getAttendanceForPlayer('Flóra Takács')).toHaveLength(1); // csak a "Flóra" rekord (a kisbetűs alias nem egyezik)
    expect(await fs.getAttendanceForPlayer('Flóra')).toHaveLength(2);
  });
});

// ═════════════════════════════════════════════════════════════════
describe('Regisztráció oldal — registerAttendees', () => {
  beforeEach(() => actAs('admin'));

  it('új résztvevőt felvesz', async () => {
    const r = await fs.registerAttendees([{ name: 'Anna', status: 'Yes', event_date: D1 }]);
    expect(r).toEqual({ added: 1, alreadyPresent: 0, clearedDeclines: 0 });
    expect(await fs.getAttendanceForDate(D1)).toEqual(['Anna']);
  });

  it('JAVÍTOTT HIBA: aki korábban lemondta, azt is vissza lehet tenni', async () => {
    await seedAttendance([att('Béla', 'No')]);
    const r = await fs.registerAttendees([{ name: 'Béla', status: 'Yes', event_date: D1 }]);
    expect(r).toEqual({ added: 1, alreadyPresent: 0, clearedDeclines: 1 });
    expect(await fs.getAttendanceForDate(D1)).toEqual(['Béla']);
  });

  it('aki már ott van, azt nem duplikálja', async () => {
    await seedAttendance([att('Anna', 'Yes')]);
    const r = await fs.registerAttendees([{ name: 'Anna', status: 'Yes', event_date: D1 }]);
    expect(r).toEqual({ added: 0, alreadyPresent: 1, clearedDeclines: 0 });
    expect((await allDocs('attendance_records')).length).toBe(1);
  });

  it('szóközzel mentett nevet is felismer meglévőként', async () => {
    await seedAttendance([att('Anna ', 'Yes')]);
    const r = await fs.registerAttendees([{ name: 'Anna', status: 'Yes', event_date: D1 }]);
    expect(r.alreadyPresent).toBe(1);
  });

  it('a teszt módú rekordot nem tekinti meglévőnek', async () => {
    await seedAttendance([att('Anna', 'Yes', D1, 'teszt')]);
    expect((await fs.registerAttendees([{ name: 'Anna', status: 'Yes', event_date: D1 }])).added).toBe(1);
  });

  it('több nevet és vendéget egyszerre, több dátumra', async () => {
    const r = await fs.registerAttendees([
      { name: 'Anna', status: 'Yes', event_date: D1 },
      { name: 'Anna - Kati', status: 'Yes', event_date: D1 },
      { name: 'Béla', status: 'Yes', event_date: D2 },
    ]);
    expect(r.added).toBe(3);
    expect(await fs.getAttendanceForDate(D1)).toEqual(['Anna', 'Anna - Kati']);
    expect(await fs.getAttendanceForDate(D2)).toEqual(['Béla']);
  });

  it('valós módot és szerver időbélyeget ír', async () => {
    await fs.registerAttendees([{ name: ' Anna ', status: 'Yes', event_date: D1 }]);
    const [d] = await allDocs('attendance_records');
    expect(d).toMatchObject({ name: 'Anna', status: 'Yes', event_date: D1, mode: 'valós' });
    expect(d.timestamp).toBeTruthy();
  });

  it('üres listára nem ír semmit', async () => {
    expect(await fs.registerAttendees([])).toEqual({ added: 0, alreadyPresent: 0, clearedDeclines: 0 });
  });

  it.each<Role>(['anon', 'member', 'editor'])('%s NEM regisztrálhat, NEM jelentkezhet és NEM törölhet', async (role) => {
    await seedAttendance([att('Béla', 'Yes')]);
    actAs(role);
    const denied = { code: 'permission-denied' };
    await expect(fs.registerAttendees([{ name: 'Anna', status: 'Yes', event_date: D1 }])).rejects.toMatchObject(denied);
    await expect(fs.upsertSelfRegistration('Anna', D1, 'Yes')).rejects.toMatchObject(denied);
    await expect(fs.addAttendanceBatch([{ name: 'Anna - Kati', status: 'Yes', event_date: D1 }])).rejects.toMatchObject(denied);
    await expect(fs.deleteAttendanceForPlayerOnDate('Béla', D1)).rejects.toMatchObject(denied);
    expect(await fs.getAttendanceForDate(D1)).toEqual(['Béla']);
  });
});

// ═════════════════════════════════════════════════════════════════
describe('Alkalmak oldal — deleteAttendanceForPlayerOnDate', () => {
  beforeEach(() => actAs('admin'));

  it('törli a résztvevőt, a duplikátumokat is', async () => {
    await seedAttendance([att('Anna', 'Yes'), att('Anna', 'Yes'), att('Béla', 'Yes')]);
    expect(await fs.deleteAttendanceForPlayerOnDate('Anna', D1)).toBe(2);
    expect(await fs.getAttendanceForDate(D1)).toEqual(['Béla']);
  });

  it('JAVÍTOTT HIBA: szóközzel mentett nevet is töröl', async () => {
    await seedAttendance([att('Anna ', 'Yes')]);
    expect(await fs.deleteAttendanceForPlayerOnDate('Anna', D1)).toBe(1);
    expect(await fs.getAttendanceForDate(D1)).toEqual([]);
  });

  it('a "No" rekordot és a más napokat nem bántja', async () => {
    await seedAttendance([att('Anna', 'Yes', D1), att('Anna', 'No', D1), att('Anna', 'Yes', D2)]);
    await fs.deleteAttendanceForPlayerOnDate('Anna', D1);
    const left = await allDocs('attendance_records');
    expect(left.map((d) => `${d.event_date}:${d.status}`).sort()).toEqual([`${D1}:No`, `${D2}:Yes`]);
  });

  it('0-t ad, ha nincs mit törölni', async () => {
    expect(await fs.deleteAttendanceForPlayerOnDate('Senki', D1)).toBe(0);
  });
});

// ═════════════════════════════════════════════════════════════════
describe('Jelenlét oldal — upsertSelfRegistration', () => {
  beforeEach(() => actAs('admin'));

  it('új jelentkezést hoz létre', async () => {
    await fs.upsertSelfRegistration('Anna', D1, 'Yes');
    expect(await fs.getAttendanceForDate(D1)).toEqual(['Anna']);
  });

  it('a meglévőt frissíti (Yes → No), nem hoz létre újat', async () => {
    await fs.upsertSelfRegistration('Anna', D1, 'Yes');
    await fs.upsertSelfRegistration('Anna', D1, 'No');
    const docs = await allDocs('attendance_records');
    expect(docs).toHaveLength(1);
    expect(docs[0].status).toBe('No');
    expect(await fs.getAttendanceForDate(D1)).toEqual([]);
  });

  it('duplikátumokat egyre vonja össze', async () => {
    await seedAttendance([att('Anna', 'Yes'), att('Anna', 'Yes'), att('Anna', 'No')]);
    await fs.upsertSelfRegistration('Anna', D1, 'Yes');
    const docs = await allDocs('attendance_records');
    expect(docs).toHaveLength(1);
    expect(await fs.getAttendanceForDate(D1)).toEqual(['Anna']);
  });

  it('régi (legacy) rekordot is tud frissíteni, valós módra állítja', async () => {
    await seedAttendance([att('Anna', 'Yes', D1, 'legacy')]);
    await fs.upsertSelfRegistration('Anna', D1, 'No');
    const [d] = await allDocs('attendance_records');
    expect(d).toMatchObject({ status: 'No', mode: 'valós' });
  });
});

// ═════════════════════════════════════════════════════════════════
describe('Tagok oldal — tagkezelés', () => {
  beforeEach(() => actAs('editor')); // Csenge szerkesztői jogával

  it('felvesz, rendezve listáz, alapból aktív', async () => {
    await fs.addMember({ name: '  Zoli  ', email: 'zoli@example.com', active: true });
    await fs.addMember({ name: 'Anna', email: 'anna@example.com', active: false });
    const list = await fs.getAllMembers();
    expect(list.map((m) => m.name)).toEqual(['Anna', 'Zoli']); // trim + rendezés
    expect(list.find((m) => m.name === 'Anna')!.active).toBe(false);
  });

  it('a hiányzó active mezőt aktívnak veszi', async () => {
    await seed(env, (db) => setDoc(doc(db, 'members/x'), { name: 'Régi Tag', email: 'regi@example.com' }));
    expect((await fs.getAllMembers())[0].active).toBe(true);
  });

  it('getMemberByEmail: kisbetűs email alapján megtalálja', async () => {
    await fs.addMember({ name: 'Anna', email: 'anna@example.com', active: true });
    expect((await fs.getMemberByEmail('Anna@Example.com'))?.name).toBe('Anna');
    expect(await fs.getMemberByEmail('nincs@example.com')).toBeNull();
  });

  it('JAVÍTOTT HIBA: nagybetűvel felvett email címmel is megtalálja (nincs duplikált tag belépéskor)', async () => {
    const id = await fs.addMember({ name: 'Csenge Domokos', email: 'Csenge.Domokos@Gmail.com', active: true });
    const found = await fs.getMemberByEmail('csenge.domokos@gmail.com');
    expect(found?.id).toBe(id);
  });

  it('JAVÍTOTT HIBA: szerkesztéskor is kisbetűsíti az email címet', async () => {
    const id = await fs.addMember({ name: 'Anna', email: 'anna@example.com', active: true });
    await fs.updateMember(id, { email: ' Anna.Uj@Example.com ' });
    expect((await fs.getMemberByEmail('anna.uj@example.com'))?.id).toBe(id);
  });

  it('átnevez, inaktivál, töröl', async () => {
    const id = await fs.addMember({ name: 'Anna', email: 'anna@example.com', active: true });
    await fs.updateMember(id, { name: ' Anna Kovács ', active: false });
    expect(await fs.getAllMembers()).toMatchObject([{ id, name: 'Anna Kovács', active: false }]);
    await fs.deleteMember(id);
    expect(await fs.getAllMembers()).toEqual([]);
  });

  it('írás után a cache frissül (nem mutat régi adatot)', async () => {
    expect(await fs.getAllMembers()).toEqual([]);
    await fs.addMember({ name: 'Anna', email: 'anna@example.com', active: true });
    expect(await fs.getAllMembers()).toHaveLength(1);
  });

  it('updateMemberPrefs csak a beállításokat írja, a többi mező marad', async () => {
    const id = await fs.addMember({ name: 'Anna', email: 'anna@example.com', active: true });
    await fs.updateMemberPrefs(id, { notifications: { ...fs.DEFAULT_NOTIFICATION_PREFS, enabled: true } });
    const m = await fs.getMemberByEmail('anna@example.com');
    expect(m).toMatchObject({ name: 'Anna', email: 'anna@example.com', active: true });
    expect(m!.prefs!.notifications!.enabled).toBe(true);
  });

  it('sima tag NEM vehet fel más tagot', async () => {
    actAs('member');
    await expect(fs.addMember({ name: 'X', email: 'x@example.com', active: true })).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('alapértelmezett értesítési beállítás: kikapcsolva, csendes órák 22–07', () => {
    expect(fs.DEFAULT_NOTIFICATION_PREFS.enabled).toBe(false);
    expect(fs.DEFAULT_NOTIFICATION_PREFS.quietHours).toEqual({ enabled: false, from: '22:00', to: '07:00' });
  });
});

// ═════════════════════════════════════════════════════════════════
describe('Beállítások — lemondott edzések', () => {
  beforeEach(() => actAs('admin'));

  it('lemond, listáz (legújabb elöl), visszavon', async () => {
    const id1 = await fs.addCancelledSession('2026-05-12', '  terem zárva  ');
    await fs.addCancelledSession('2026-06-02', '   ');
    const list = await fs.getCancelledSessionsWithIds();
    expect(list.map((c) => c.date)).toEqual(['2026-06-02', '2026-05-12']);
    expect(list[1]).toEqual({ id: id1, date: '2026-05-12', reason: 'terem zárva' });
    expect(list[0].reason).toBeUndefined(); // üres indoklást nem ment

    const map = await fs.getCancelledSessions();
    expect(map.get('2026-05-12')?.reason).toBe('terem zárva');

    await fs.deleteCancelledSession(id1);
    expect((await fs.getCancelledSessions()).has('2026-05-12')).toBe(false);
  });

  it('a szerkesztő NEM mondhat le edzést', async () => {
    actAs('editor');
    await expect(fs.addCancelledSession('2026-05-12')).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('bárki láthatja a lemondott edzéseket', async () => {
    await fs.addCancelledSession('2026-05-12');
    invalidateAll();
    actAs('anon');
    expect((await fs.getCancelledSessions()).has('2026-05-12')).toBe(true);
  });
});

// ═════════════════════════════════════════════════════════════════
describe('Elszámolás — számlák és mentett elszámolások', () => {
  beforeEach(() => actAs('admin'));

  it('getAllInvoices: legújabb hónap elöl, számokká alakítva', async () => {
    await seed(env, async (db) => {
      await setDoc(doc(db, 'invoices/a'), { inv_date: '2026-04-02', target_year: 2026, target_month: 3, amount: 96000 });
      await setDoc(doc(db, 'invoices/b'), { inv_date: '2026-06-02', target_year: '2026', target_month: '5', amount: '103520' });
      await setDoc(doc(db, 'invoices/c'), { inv_date: '2025-12-02', target_year: 2025, target_month: 11, amount: 80000 });
    });
    const list = await fs.getAllInvoices();
    expect(list.map((i) => `${i.target_year}-${i.target_month}`)).toEqual(['2026-5', '2026-3', '2025-11']);
    expect(list[0].amount).toBe(103_520);
  });

  it('saveSettlement → getSettlement oda-vissza (Python-kompatibilis formátum)', async () => {
    const id = await fs.saveSettlement({
      year: 2026,
      month: 5,
      monthName: 'Május',
      breakdown: [{ date: D1, costPerSession: 25_880.4, attendeeCount: 8, costPerPerson: 3235.05 }],
      perPerson: [{ name: 'Anna', count: 4, amount: 12_940.2 }],
    });
    expect(id).toBe('2026-05'); // kétjegyű hónap az azonosítóban

    const s = await fs.getSettlement(2026, 5);
    expect(s).toMatchObject({ id: '2026-05', year: 2026, month: 5, monthName: 'Május' });
    expect(s!.breakdown).toEqual([{ date: D1, costPerSession: 25_880, attendeeCount: 8, costPerPerson: 3235 }]);
    expect(s!.perPerson).toEqual([{ name: 'Anna', count: 4, amount: 12_940.2 }]);
  });

  it('getSettlement: régi (Streamlit) formátumot is olvas', async () => {
    await seed(env, (db) =>
      setDoc(doc(db, 'settlements/2025-11'), {
        year: 2025,
        month_num: 11,
        month_name: 'November',
        df_elszamolas: JSON.stringify([{ 'Dátum': '2025-11-04', 'Költség \\ alkalom': '20 000 Ft', 'Létszám': '10 fő', 'Költség \\ Fő': '2000 Ft' }]),
        df_osszesito: JSON.stringify([{ 'Név': 'Béla', 'Részvétel száma': 3, 'Fizetendő (Ft)': 6000 }]),
      }),
    );
    const s = await fs.getSettlement(2025, 11);
    expect(s!.breakdown[0]).toEqual({ date: '2025-11-04', costPerSession: 20_000, attendeeCount: 10, costPerPerson: 2000 });
    expect(s!.perPerson[0]).toEqual({ name: 'Béla', count: 3, amount: 6000 });
  });

  it('getSettlement: hiányzó hónap → null', async () => {
    expect(await fs.getSettlement(2020, 1)).toBeNull();
  });

  it('getAllSettlements és getSettlementsForPlayer', async () => {
    for (const [m, name] of [[3, 'Március'], [5, 'Május']] as const) {
      await fs.saveSettlement({ year: 2026, month: m, monthName: name, breakdown: [], perPerson: [{ name: 'Anna', count: m, amount: m * 1000 }] });
    }
    await fs.saveSettlement({ year: 2026, month: 4, monthName: 'Április', breakdown: [], perPerson: [{ name: 'Béla', count: 1, amount: 2000 }] });

    expect((await fs.getAllSettlements()).map((s) => s.month)).toEqual([5, 4, 3]);
    expect(await fs.getSettlementsForPlayer('Anna')).toEqual([
      { year: 2026, month: 5, monthName: 'Május', count: 5, amount: 5000 },
      { year: 2026, month: 3, monthName: 'Március', count: 3, amount: 3000 },
    ]);
  });

  it('a szerkesztő NEM látja a pénzügyi adatokat', async () => {
    actAs('editor');
    await expect(fs.getAllInvoices()).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(fs.getAllSettlements()).rejects.toMatchObject({ code: 'permission-denied' });
  });
});

// ═════════════════════════════════════════════════════════════════
describe('Befizetések — Revolut név-párosítások', () => {
  beforeEach(() => actAs('admin'));

  it('felvesz (trim), rendezve listáz, töröl', async () => {
    await fs.addNameMapping('  KISS J  ', 'János Kiss');
    const id = await fs.addNameMapping('NAGY E', 'Éva Nagy');
    const list = await fs.getAllNameMappings();
    expect(list.map((m) => `${m.revolutName}→${m.systemName}`)).toEqual(['NAGY E→Éva Nagy', 'KISS J→János Kiss']);
    await fs.deleteNameMapping(id);
    expect(await fs.getAllNameMappings()).toHaveLength(1);
  });

  it('ugyanarra a tagra az új párosítás felülírja a régit', async () => {
    await fs.addNameMapping('KISS J', 'János Kiss');
    await fs.addNameMapping('KISS JANOS', 'János Kiss');
    const list = await fs.getAllNameMappings();
    expect(list).toHaveLength(1);
    expect(list[0].revolutName).toBe('KISS JANOS');
  });
});

// ═════════════════════════════════════════════════════════════════
describe('Beállítások, naplók, kapcsolat', () => {
  beforeEach(() => actAs('admin'));

  it('getAppConfig: üres alapértelmezés, mentés után visszaolvasható', async () => {
    expect(await fs.getAppConfig()).toEqual({ senderName: '', emailFooter: '' });
    await fs.saveAppConfig({ senderName: 'Röpi', emailFooter: 'Üdv!' });
    expect(await fs.getAppConfig()).toEqual({ senderName: 'Röpi', emailFooter: 'Üdv!' });
  });

  it('getAppLogs: legújabb elöl, limit szerint', async () => {
    await seed(env, async (db) => {
      for (let i = 1; i <= 5; i++) {
        await setDoc(doc(db, `app_logs/l${i}`), { level: i === 5 ? 'ERROR' : 'INFO', message: `üzenet ${i}`, timestamp: new Date(2026, 4, i) });
      }
    });
    const logs = await fs.getAppLogs(3);
    expect(logs.map((l) => l.message)).toEqual(['üzenet 5', 'üzenet 4', 'üzenet 3']);
    expect(logs[0].level).toBe('ERROR');
  });

  it('pingFirestore: admin írni-olvasni-törölni tud, és nem hagy szemetet', async () => {
    expect(await fs.pingFirestore()).toBe(true);
    expect(await allDocs('test_ping')).toEqual([]);
  });

  it('pingFirestore: nem admin hibát kap', async () => {
    actAs('editor');
    await expect(fs.pingFirestore()).rejects.toMatchObject({ code: 'permission-denied' });
  });
});

// Kis ellenőrzés, hogy a mock tényleg az emulátorra mutat
describe('teszt-infrastruktúra', () => {
  it('az app kódja az emulátoros adatbázist használja', async () => {
    actAs('admin');
    await fs.addCancelledSession('2026-05-12');
    let found = false;
    await seed(env, async (db) => {
      found = !(await getDocs(collection(db, 'cancelled_sessions'))).empty;
      expect((await getDoc(doc(db, 'cancelled_sessions/nincs'))).exists()).toBe(false);
    });
    expect(found).toBe(true);
  });
});

// ═════════════════════════════════════════════════════════════════
describe('régi "X vendége (Y)" vendégrekordok', () => {
  it('egységes néven olvassa, nem duplikálja, és törölni is tudja', async () => {
    actAs('admin');
    await seedAttendance([att('Lea vendége (Zoé)', 'Yes')]);
    expect(await fs.getAttendanceForDate(D1)).toEqual(['Lea - Zoé']);
    expect((await fs.getAllAttendanceRecords()).map((r) => r.name)).toEqual(['Lea - Zoé']);
    expect(await fs.getAttendanceForPlayer('Lea - Zoé')).toHaveLength(1);
    expect(await fs.registerAttendees([{ name: 'Lea - Zoé', status: 'Yes', event_date: D1 }]))
      .toEqual({ added: 0, alreadyPresent: 1, clearedDeclines: 0 });
    expect(await fs.deleteAttendanceForPlayerOnDate('Lea - Zoé', D1)).toBe(1);
  });

  it('mentett elszámolásban is a meghívóhoz tartozik', async () => {
    actAs('admin');
    await fs.saveSettlement({
      year: 2026, month: 5, monthName: 'Május', breakdown: [],
      perPerson: [{ name: 'Lea vendége (Zoé)', count: 1, amount: 2000 }],
    });
    expect((await fs.getSettlement(2026, 5))!.perPerson).toEqual([{ name: 'Lea - Zoé', count: 1, amount: 2000 }]);
  });
});
