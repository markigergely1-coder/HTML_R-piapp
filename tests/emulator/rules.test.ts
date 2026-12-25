/**
 * Firestore Security Rules tesztek — a firestore.rules fájlt ellenőrzik
 * szerepkörönként (vendég, tag, szerkesztő, admin) az emulátoron.
 */
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
} from 'firebase/firestore';
import { createEnv, dbFor, seed, USERS, type Role } from './helpers';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await createEnv();
});
afterAll(async () => {
  await env?.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
});

const validAttendance = { name: 'Teszt Elek', status: 'Yes', event_date: '2026-05-12', mode: 'valós' };

// ─────────────────────────────────────────────────────────────────
describe('attendance_records (jelenlét)', () => {
  beforeEach(async () => {
    await seed(env, async (db) => {
      await setDoc(doc(db, 'attendance_records/a1'), validAttendance);
      await setDoc(doc(db, 'attendance_records/legacy1'), { name: 'Régi Rekord', status: 'Yes', event_date: '2024-01-09', mode: 'legacy' });
    });
  });

  it.each<Role>(['anon', 'member', 'editor', 'admin'])('%s olvashatja', async (role) => {
    await assertSucceeds(getDoc(doc(dbFor(env, role), 'attendance_records/a1')));
    await assertSucceeds(getDocs(query(collection(dbFor(env, role), 'attendance_records'), where('event_date', '==', '2026-05-12'))));
  });

  it.each<Role>(['admin', 'admin2'])('%s rögzíthet, módosíthat és törölhet', async (role) => {
    await assertSucceeds(addDoc(collection(dbFor(env, role), 'attendance_records'), validAttendance));
    await assertSucceeds(updateDoc(doc(dbFor(env, role), 'attendance_records/a1'), { status: 'No' }));
    await assertSucceeds(deleteDoc(doc(dbFor(env, role), 'attendance_records/a1')));
  });

  it.each<Role>(['anon', 'member', 'editor', 'unverifiedAdmin'])('%s NEM rögzíthet, NEM módosíthat és NEM törölhet', async (role) => {
    await assertFails(addDoc(collection(dbFor(env, role), 'attendance_records'), validAttendance));
    await assertFails(updateDoc(doc(dbFor(env, role), 'attendance_records/a1'), { status: 'No' }));
    await assertFails(deleteDoc(doc(dbFor(env, role), 'attendance_records/a1')));
  });

  it.each([
    ['mode nélkül', { name: 'A', status: 'Yes', event_date: '2026-05-12' }],
    ['mode = qr', { ...validAttendance, mode: 'qr' }],
    ['mode = legacy', { ...validAttendance, mode: 'legacy' }],
    ['status = No', { ...validAttendance, status: 'No' }],
    ['99 karakteres név', { ...validAttendance, name: 'x'.repeat(99) }],
  ])('érvényes létrehozás: %s', async (_label, data) => {
    await assertSucceeds(addDoc(collection(dbFor(env, 'admin'), 'attendance_records'), data));
  });

  it.each([
    ['ismeretlen status', { ...validAttendance, status: 'Maybe' }],
    ['kisbetűs status', { ...validAttendance, status: 'yes' }],
    ['üres név', { ...validAttendance, name: '' }],
    ['100 karakteres név', { ...validAttendance, name: 'x'.repeat(100) }],
    ['név nem string', { ...validAttendance, name: 42 }],
    ['teszt mód', { ...validAttendance, mode: 'teszt' }],
    ['dátum nem string', { ...validAttendance, event_date: 20260512 }],
    ['hiányzó dátum', { name: 'A', status: 'Yes', mode: 'valós' }],
  ])('elutasított létrehozás: %s', async (_label, data) => {
    await assertFails(addDoc(collection(dbFor(env, 'admin'), 'attendance_records'), data));
  });

  it('a státusz módosítható (Yes → No)', async () => {
    await assertSucceeds(updateDoc(doc(dbFor(env, 'admin'), 'attendance_records/a1'), { status: 'No' }));
  });

  it('régi (legacy) rekord státusza is módosítható', async () => {
    await assertSucceeds(updateDoc(doc(dbFor(env, 'admin'), 'attendance_records/legacy1'), { status: 'No' }));
  });

  it('mode nélküli régi rekord is módosítható', async () => {
    await seed(env, (db) => setDoc(doc(db, 'attendance_records/old'), { name: 'Ősi', status: 'Yes', event_date: '2023-05-02' }));
    await assertSucceeds(updateDoc(doc(dbFor(env, 'admin'), 'attendance_records/old'), { status: 'No' }));
  });

  it('a név NEM módosítható', async () => {
    await assertFails(updateDoc(doc(dbFor(env, 'admin'), 'attendance_records/a1'), { name: 'Más Valaki' }));
  });

  it('a dátum NEM módosítható', async () => {
    await assertFails(updateDoc(doc(dbFor(env, 'admin'), 'attendance_records/a1'), { event_date: '2026-05-19' }));
  });

  it('módosításnál is érvényes státusz kell', async () => {
    await assertFails(updateDoc(doc(dbFor(env, 'admin'), 'attendance_records/a1'), { status: 'Talán' }));
  });
});

// ─────────────────────────────────────────────────────────────────
describe('cancelled_sessions (lemondott edzések)', () => {
  it.each<Role>(['anon', 'member'])('%s olvashatja', async (role) => {
    await assertSucceeds(getDocs(collection(dbFor(env, role), 'cancelled_sessions')));
  });

  it('admin lemondhat edzést', async () => {
    await assertSucceeds(addDoc(collection(dbFor(env, 'admin'), 'cancelled_sessions'), { date: '2026-05-12', reason: 'teszt' }));
  });

  it.each<Role>(['anon', 'member', 'editor', 'unverifiedAdmin'])('%s NEM mondhat le edzést', async (role) => {
    await assertFails(addDoc(collection(dbFor(env, role), 'cancelled_sessions'), { date: '2026-05-12' }));
  });
});

// ─────────────────────────────────────────────────────────────────
describe('members (tagok)', () => {
  beforeEach(async () => {
    await seed(env, async (db) => {
      await setDoc(doc(db, 'members/m-member'), { name: 'Játékos', email: USERS.member.email, active: true });
      await setDoc(doc(db, 'members/m-other'), { name: 'Másik', email: USERS.other.email, active: true });
    });
  });

  it('bejelentkezés nélkül NEM olvasható (emailek védelme)', async () => {
    await assertFails(getDocs(collection(dbFor(env, 'anon'), 'members')));
  });

  it.each<Role>(['member', 'editor', 'admin'])('%s olvashatja a taglistát', async (role) => {
    await assertSucceeds(getDocs(collection(dbFor(env, role), 'members')));
  });

  it.each<Role>(['admin', 'admin2', 'editor'])('%s bárkit felvehet, szerkeszthet, törölhet', async (role) => {
    const db = dbFor(env, role);
    await assertSucceeds(setDoc(doc(db, 'members/new'), { name: 'Új Tag', email: 'uj@example.com', active: true }));
    await assertSucceeds(updateDoc(doc(db, 'members/m-other'), { name: 'Átnevezett', active: false }));
    await assertSucceeds(deleteDoc(doc(db, 'members/m-other')));
  });

  it('tag létrehozhatja a SAJÁT rekordját (első belépés)', async () => {
    await env.clearFirestore();
    await assertSucceeds(setDoc(doc(dbFor(env, 'member'), 'members/self'), { name: 'Én', email: USERS.member.email, active: true }));
  });

  it('a saját rekord emailje kis/nagybetű-függetlenül egyezik', async () => {
    await assertSucceeds(setDoc(doc(dbFor(env, 'member'), 'members/self2'), { name: 'Én', email: USERS.member.email.toUpperCase(), active: true }));
  });

  it('tag NEM hozhat létre rekordot más email címmel', async () => {
    await assertFails(setDoc(doc(dbFor(env, 'member'), 'members/fake'), { name: 'Hamis', email: 'valaki@example.com', active: true }));
  });

  it('nem megerősített email címmel nem lehet rekordot létrehozni', async () => {
    await assertFails(setDoc(doc(dbFor(env, 'unverifiedAdmin'), 'members/x'), { name: 'X', email: USERS.admin.email, active: true }));
  });

  it('tag módosíthatja a saját nevét és beállításait', async () => {
    await assertSucceeds(updateDoc(doc(dbFor(env, 'member'), 'members/m-member'), { name: 'Új Nevem', prefs: { notifications: { enabled: true } } }));
  });

  it('tag NEM módosíthatja a saját email címét', async () => {
    await assertFails(updateDoc(doc(dbFor(env, 'member'), 'members/m-member'), { email: 'uj-cim@example.com' }));
  });

  it('tag NEM módosíthatja más rekordját', async () => {
    await assertFails(updateDoc(doc(dbFor(env, 'member'), 'members/m-other'), { name: 'Feltört' }));
  });

  it('tag NEM törölheti a saját rekordját sem', async () => {
    await assertFails(deleteDoc(doc(dbFor(env, 'member'), 'members/m-member')));
  });

  it('vendég NEM írhat', async () => {
    await assertFails(setDoc(doc(dbFor(env, 'anon'), 'members/x'), { name: 'X', email: 'x@example.com', active: true }));
  });
});

// ─────────────────────────────────────────────────────────────────
describe('admin-only kollekciók (pénzügy, beállítások)', () => {
  const ADMIN_ONLY = ['invoices', 'settlements', 'revolut_name_mapping', 'test_ping', 'app_config'];

  it.each(ADMIN_ONLY)('%s: admin olvashat és írhat', async (coll) => {
    const db = dbFor(env, 'admin');
    await assertSucceeds(setDoc(doc(db, `${coll}/t1`), { x: 1 }));
    await assertSucceeds(getDoc(doc(db, `${coll}/t1`)));
    await assertSucceeds(deleteDoc(doc(db, `${coll}/t1`)));
  });

  for (const role of ['editor', 'member', 'anon', 'unverifiedAdmin'] as Role[]) {
    it.each(ADMIN_ONLY)(`%s: ${role} NEM olvashat és NEM írhat`, async (coll) => {
      await seed(env, (db) => setDoc(doc(db, `${coll}/t1`), { x: 1 }));
      const db = dbFor(env, role);
      await assertFails(getDoc(doc(db, `${coll}/t1`)));
      await assertFails(setDoc(doc(db, `${coll}/t2`), { x: 1 }));
    });
  }
});

// ─────────────────────────────────────────────────────────────────
describe('app_logs (naplók)', () => {
  it('bejelentkezett felhasználó naplózhat', async () => {
    await assertSucceeds(addDoc(collection(dbFor(env, 'member'), 'app_logs'), { level: 'INFO', message: 'teszt' }));
  });

  it('vendég NEM naplózhat', async () => {
    await assertFails(addDoc(collection(dbFor(env, 'anon'), 'app_logs'), { level: 'INFO', message: 'spam' }));
  });

  it('csak admin olvashatja és törölheti', async () => {
    await seed(env, (db) => setDoc(doc(db, 'app_logs/l1'), { level: 'INFO', message: 'x' }));
    await assertFails(getDoc(doc(dbFor(env, 'member'), 'app_logs/l1')));
    await assertFails(getDoc(doc(dbFor(env, 'editor'), 'app_logs/l1')));
    await assertFails(deleteDoc(doc(dbFor(env, 'member'), 'app_logs/l1')));
    await assertSucceeds(getDoc(doc(dbFor(env, 'admin'), 'app_logs/l1')));
    await assertSucceeds(deleteDoc(doc(dbFor(env, 'admin'), 'app_logs/l1')));
  });
});

// ─────────────────────────────────────────────────────────────────
describe('push_subscriptions (értesítési feliratkozások)', () => {
  beforeEach(async () => {
    await seed(env, async (db) => {
      await setDoc(doc(db, 'push_subscriptions/mine'), { memberId: 'm-member', memberEmail: USERS.member.email, token: 't1', enabled: true });
      await setDoc(doc(db, 'push_subscriptions/theirs'), { memberId: 'm-other', memberEmail: USERS.other.email, token: 't2', enabled: true });
    });
  });

  it('a saját email címre lehet feliratkozni', async () => {
    await assertSucceeds(addDoc(collection(dbFor(env, 'member'), 'push_subscriptions'), { memberId: 'm-member', memberEmail: USERS.member.email, token: 't3' }));
  });

  it('más email címére NEM lehet feliratkozni', async () => {
    await assertFails(addDoc(collection(dbFor(env, 'member'), 'push_subscriptions'), { memberId: 'm-other', memberEmail: USERS.other.email, token: 't3' }));
  });

  it('email nélkül NEM lehet feliratkozni (ez volt a Jelenlét oldal hibája)', async () => {
    await assertFails(addDoc(collection(dbFor(env, 'member'), 'push_subscriptions'), { memberId: 'm-member', token: 't3' }));
  });

  it('a sajátját olvashatja, módosíthatja, törölheti', async () => {
    const db = dbFor(env, 'member');
    await assertSucceeds(getDoc(doc(db, 'push_subscriptions/mine')));
    await assertSucceeds(updateDoc(doc(db, 'push_subscriptions/mine'), { enabled: false }));
    await assertSucceeds(deleteDoc(doc(db, 'push_subscriptions/mine')));
  });

  it('másét NEM olvashatja és NEM törölheti', async () => {
    const db = dbFor(env, 'member');
    await assertFails(getDoc(doc(db, 'push_subscriptions/theirs')));
    await assertFails(deleteDoc(doc(db, 'push_subscriptions/theirs')));
  });

  it('a szerkesztő sem fér hozzá másokéhoz', async () => {
    await assertFails(getDoc(doc(dbFor(env, 'editor'), 'push_subscriptions/theirs')));
  });

  it('admin mindenkiét olvashatja és törölheti', async () => {
    await assertSucceeds(getDoc(doc(dbFor(env, 'admin'), 'push_subscriptions/theirs')));
    await assertSucceeds(deleteDoc(doc(dbFor(env, 'admin'), 'push_subscriptions/theirs')));
  });
});

// ─────────────────────────────────────────────────────────────────
describe('device_registrations (QR check-in eszközök)', () => {
  beforeEach(async () => {
    await seed(env, (db) => setDoc(doc(db, 'device_registrations/dev1'), { name: 'Anna', deviceId: 'dev1' }));
  });

  it('egy eszköz bárki által lekérhető', async () => {
    await assertSucceeds(getDoc(doc(dbFor(env, 'anon'), 'device_registrations/dev1')));
  });

  it('a teljes lista csak adminnak', async () => {
    await assertFails(getDocs(collection(dbFor(env, 'anon'), 'device_registrations')));
    await assertFails(getDocs(collection(dbFor(env, 'editor'), 'device_registrations')));
    await assertSucceeds(getDocs(collection(dbFor(env, 'admin'), 'device_registrations')));
  });

  it('eszköz regisztrálható engedélyezett mezőkkel', async () => {
    await assertSucceeds(setDoc(doc(dbFor(env, 'anon'), 'device_registrations/dev2'), { name: 'Béla', deviceId: 'dev2', userAgent: 'x', created_at: 1 }));
  });

  it('nem engedélyezett mezővel NEM', async () => {
    await assertFails(setDoc(doc(dbFor(env, 'anon'), 'device_registrations/dev3'), { name: 'Béla', isAdmin: true }));
  });

  it('túl hosszú vagy üres névvel NEM', async () => {
    await assertFails(setDoc(doc(dbFor(env, 'anon'), 'device_registrations/dev4'), { name: 'x'.repeat(100) }));
    await assertFails(setDoc(doc(dbFor(env, 'anon'), 'device_registrations/dev5'), { name: '' }));
  });

  it('törlés csak adminnak', async () => {
    await assertFails(deleteDoc(doc(dbFor(env, 'anon'), 'device_registrations/dev1')));
    await assertSucceeds(deleteDoc(doc(dbFor(env, 'admin'), 'device_registrations/dev1')));
  });
});

// ─────────────────────────────────────────────────────────────────
describe('régi (Streamlit) kollekciók', () => {
  it.each(['historical_session_totals', 'legacy_attendance'])('%s: bárki olvashatja, csak admin írhatja', async (coll) => {
    await assertSucceeds(getDocs(collection(dbFor(env, 'anon'), coll)));
    await assertFails(setDoc(doc(dbFor(env, 'member'), `${coll}/x`), { a: 1 }));
    await assertFails(setDoc(doc(dbFor(env, 'editor'), `${coll}/x`), { a: 1 }));
    await assertSucceeds(setDoc(doc(dbFor(env, 'admin'), `${coll}/x`), { a: 1 }));
  });
});

describe('ismeretlen kollekció', () => {
  it('alapból minden tiltva, adminnak is', async () => {
    await assertFails(getDocs(collection(dbFor(env, 'admin'), 'random_collection')));
    await assertFails(setDoc(doc(dbFor(env, 'admin'), 'random_collection/x'), { a: 1 }));
  });
});
