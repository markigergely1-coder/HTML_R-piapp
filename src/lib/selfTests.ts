/**
 * Élő ön-tesztek a Diagnosztika → Tesztek fülhöz.
 *
 * A böngészőben, az ÉLES apppal futnak, és NEM változtatnak az adatokon:
 *  - írni csak a `test_ping` (ideiglenes, rögtön törölt) és az `app_logs` (1 naplósor) kollekcióba írnak;
 *  - a "tiltott műveletek" tesztek olyan írást próbálnak, amit a szabályoknak el KELL utasítaniuk;
 *  - ami kifelé hatna (push, email), az `manual: true` — csak egyenként, kattintásra fut.
 *
 * Új teszt: adj hozzá egy elemet a TESTS listához. A `run` dobjon hibát ha elbukik,
 * dobjon `SkipError`-t ha nem értelmezhető (pl. nincs push engedély), és adhat vissza
 * egy rövid szöveges részletet sikernél.
 */

import {
  collection,
  addDoc,
  getDocs,
  deleteDoc,
  query,
  where,
  limit,
} from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, db, auth, VAPID_KEY } from './firebase';
import { authState, ADMIN_EMAILS, EDITOR_EMAILS } from './auth.svelte';
import * as fs from './firestore';
import { invalidateAll } from './cache';
import {
  todayInHungary,
  pastTuesdaysForDisplay,
  weekdayOf,
  getTuesdaysInMonth,
  formatDateHuLong,
} from './dates';
import { formatHuf, estimateCost } from './cost';
import { calculateMonthlyAccounting } from './accounting';
import { parseRevolutCsv, matchPayments } from './revolut';
import { detectInAppBrowser } from './inappBrowser';
import { isPushSupported, currentPermission, getMySubscriptions } from './notifications';
import { MONTHS_HU } from './config';
import { logEvent } from './logger';

export class SkipError extends Error {}

export interface SelfTest {
  id: string;
  group: string;
  name: string;
  description: string;
  /** Kifelé hat (push / email) → a "Mind futtatása" kihagyja. */
  manual?: boolean;
  run: () => Promise<string | void>;
}

export type TestStatus = 'idle' | 'running' | 'pass' | 'fail' | 'skip';

export interface TestResult {
  status: TestStatus;
  detail?: string;
  ms?: number;
}

// ─── Segédek ───

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

function requireAuth(): string {
  const email = authState.user?.email;
  if (!email) throw new SkipError('Nincs bejelentkezve.');
  return email.toLowerCase();
}

function errCode(e: unknown): string {
  return (e as { code?: string })?.code ?? '';
}

/** Elvárjuk, hogy a művelet JOGOSULTSÁG hiányában bukjon el. */
async function expectDenied(op: () => Promise<unknown>, cleanup?: (result: unknown) => Promise<void>): Promise<string> {
  let result: unknown;
  try {
    result = await op();
  } catch (e) {
    if (errCode(e) === 'permission-denied') return 'Elutasítva, ahogy kell ✓';
    throw new Error(`Más hiba jött, mint jogosultsági: ${errCode(e) || String(e)}`);
  }
  if (cleanup) await cleanup(result).catch(() => {});
  throw new Error('BIZTONSÁGI HIBA: a szabályok ENGEDTÉK ezt a műveletet!');
}

const plural = (n: number, word: string) => `${n} ${word}`;

// ─── A tesztek ───

export const TESTS: SelfTest[] = [
  // ════════ Környezet ════════
  {
    id: 'env-firebase-config',
    group: 'Környezet',
    name: 'Firebase konfiguráció',
    description: 'A build tartalmazza a Firebase kapcsolódási adatait (.env).',
    async run() {
      const env = import.meta.env;
      const keys = ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_APP_ID', 'VITE_FIREBASE_MESSAGING_SENDER_ID'];
      const missing = keys.filter((k) => !env[k]);
      assert(missing.length === 0, `Hiányzik: ${missing.join(', ')}`);
      return `Projekt: ${env.VITE_FIREBASE_PROJECT_ID}`;
    },
  },
  {
    id: 'env-vapid',
    group: 'Környezet',
    name: 'Push (VAPID) kulcs',
    description: 'A web push értesítésekhez szükséges kulcs be van állítva.',
    async run() {
      assert(!!VAPID_KEY, 'VITE_FIREBASE_VAPID_KEY hiányzik a buildből');
      return `${VAPID_KEY!.length} karakter`;
    },
  },
  {
    id: 'env-online',
    group: 'Környezet',
    name: 'Internetkapcsolat',
    description: 'A böngésző online állapotban van.',
    async run() {
      assert(navigator.onLine, 'A böngésző offline');
      return 'Online';
    },
  },
  {
    id: 'env-service-worker',
    group: 'Környezet',
    name: 'Service worker (offline működés)',
    description: 'Az app service workere regisztrálva van (telepíthető app, offline cache).',
    async run() {
      if (!('serviceWorker' in navigator)) throw new SkipError('A böngésző nem támogat service workert');
      if (import.meta.env.DEV) throw new SkipError('Fejlesztői módban nincs service worker');
      const regs = await navigator.serviceWorker.getRegistrations();
      assert(regs.length > 0, 'Nincs regisztrált service worker');
      return regs.map((r) => new URL(r.scope).pathname).join(', ');
    },
  },
  {
    id: 'env-manifest',
    group: 'Környezet',
    name: 'App manifest',
    description: 'A telepítéshez szükséges manifest elérhető, és vannak ikonjai.',
    async run() {
      if (import.meta.env.DEV) throw new SkipError('Fejlesztői módban nincs manifest');
      const res = await fetch('/manifest.webmanifest', { cache: 'no-store' });
      assert(res.ok, `HTTP ${res.status}`);
      const m = await res.json();
      assert(m.name, 'Nincs név a manifestben');
      assert(Array.isArray(m.icons) && m.icons.length >= 3, 'Kevesebb mint 3 ikon');
      return `${m.name} · ${plural(m.icons.length, 'ikon')}`;
    },
  },
  {
    id: 'env-storage',
    group: 'Környezet',
    name: 'Helyi tárolók',
    description: 'A localStorage és az IndexedDB (offline adatbázis cache) működik.',
    async run() {
      const key = '__ropi_selftest__';
      localStorage.setItem(key, '1');
      assert(localStorage.getItem(key) === '1', 'localStorage nem olvasható vissza');
      localStorage.removeItem(key);
      assert(typeof indexedDB !== 'undefined', 'IndexedDB nem elérhető (privát mód?)');
      return 'localStorage ✓ · IndexedDB ✓';
    },
  },
  {
    id: 'env-inapp',
    group: 'Környezet',
    name: 'Nem beépített app-böngésző',
    description: 'Messenger / Facebook / Instagram böngészőjében a Google belépés nem működik.',
    async run() {
      const d = detectInAppBrowser();
      assert(!d.isInApp, `Beépített böngésző: ${d.source} — nyisd meg Chrome-ban / Safariban`);
      return d.isIOS ? 'iOS' : d.isAndroid ? 'Android' : 'Asztali';
    },
  },

  // ════════ Bejelentkezés és jogok ════════
  {
    id: 'auth-signed-in',
    group: 'Bejelentkezés és jogok',
    name: 'Bejelentkezve',
    description: 'Van bejelentkezett Google fiók, megerősített email címmel.',
    async run() {
      const email = requireAuth();
      assert(authState.user!.emailVerified, 'Az email cím nincs megerősítve — a szabályok ezt megkövetelik');
      return email;
    },
  },
  {
    id: 'auth-token',
    group: 'Bejelentkezés és jogok',
    name: 'Érvényes belépési token',
    description: 'A Firebase friss azonosító tokent tud adni (nem járt le a munkamenet).',
    async run() {
      requireAuth();
      const res = await auth.currentUser!.getIdTokenResult();
      const mins = Math.round((new Date(res.expirationTime).getTime() - Date.now()) / 60000);
      assert(mins > 0, 'A token lejárt');
      return `Még ${mins} percig érvényes · ${res.signInProvider}`;
    },
  },
  {
    id: 'auth-role',
    group: 'Bejelentkezés és jogok',
    name: 'Szerepkör',
    description: 'Az app által mutatott szerepkör egyezik a listákkal.',
    async run() {
      const email = requireAuth();
      const admin = ADMIN_EMAILS.includes(email);
      const editor = admin || EDITOR_EMAILS.includes(email);
      assert(authState.isAdmin === admin, 'Az admin jelző nem egyezik az ADMIN_EMAILS listával');
      assert(authState.isEditor === editor, 'A szerkesztő jelző nem egyezik az EDITOR_EMAILS listával');
      return admin ? 'Admin' : editor ? 'Szerkesztő' : 'Tag';
    },
  },
  {
    id: 'auth-server-matches-ui',
    group: 'Bejelentkezés és jogok',
    name: 'Szerver-jog = app-jog',
    description: 'Amit az app adminnak mutat, azt a szerver (security rules) is adminnak tekinti.',
    async run() {
      requireAuth();
      let serverAdmin = true;
      try {
        await getDocs(query(collection(db, fs.COLLECTIONS.INVOICES), limit(1)));
      } catch (e) {
        if (errCode(e) !== 'permission-denied') throw e;
        serverAdmin = false;
      }
      assert(serverAdmin === authState.isAdmin,
        `Eltérés! App: ${authState.isAdmin ? 'admin' : 'nem admin'}, szerver: ${serverAdmin ? 'admin' : 'nem admin'} — a firestore.rules és az auth.svelte.ts listája nincs szinkronban, vagy nincs deployolva`);
      return serverAdmin ? 'Mindkettő: admin' : 'Mindkettő: nem admin';
    },
  },
  {
    id: 'auth-member-record',
    group: 'Bejelentkezés és jogok',
    name: 'Saját tag-rekord',
    description: 'A bejelentkezett email címhez tartozik egy aktív tag a Tagok között.',
    async run() {
      const email = requireAuth();
      invalidateAll();
      const m = await fs.getMemberByEmail(email);
      assert(m, `Nincs tag ezzel az email címmel: ${email}`);
      assert(m.active, `A tag (${m.name}) inaktív`);
      return m.name;
    },
  },

  // ════════ Adatbázis olvasás ════════
  {
    id: 'db-attendance-recent',
    group: 'Adatbázis — olvasás',
    name: 'Legutóbbi alkalmak résztvevői',
    description: 'Az Alkalmak oldal lekérdezése (utolsó 9 kedd).',
    async run() {
      const dates = pastTuesdaysForDisplay(9);
      const map = await fs.getAttendeesByDates(dates);
      assert(map.size === dates.length, `${map.size}/${dates.length} dátum jött vissza`);
      const last = dates[dates.length - 1];
      return `${formatDateHuLong(last)}: ${plural(map.get(last)!.length, 'fő')}`;
    },
  },
  {
    id: 'db-attendance-all',
    group: 'Adatbázis — olvasás',
    name: 'Összes jelenléti rekord',
    description: 'Az Adatbázis és Statisztikák oldal teljes lekérdezése.',
    async run() {
      invalidateAll();
      const recs = await fs.getAllAttendanceRecords();
      assert(recs.length > 0, 'Egyetlen jelenléti rekord sincs');
      return plural(recs.length, 'rekord');
    },
  },
  {
    id: 'db-members',
    group: 'Adatbázis — olvasás',
    name: 'Taglista',
    description: 'A Tagok oldal és a Regisztráció névlistája.',
    async run() {
      requireAuth();
      const members = await fs.getAllMembers();
      assert(members.length > 0, 'Üres taglista');
      return `${plural(members.length, 'tag')}, ebből ${members.filter((m) => m.active).length} aktív`;
    },
  },
  {
    id: 'db-cancelled',
    group: 'Adatbázis — olvasás',
    name: 'Lemondott edzések',
    description: 'A lemondott alkalmak listája olvasható.',
    async run() {
      const list = await fs.getCancelledSessionsWithIds();
      return list.length ? `${plural(list.length, 'lemondás')}, legutóbbi: ${list[0].date}` : 'Nincs lemondás';
    },
  },
  {
    id: 'db-invoices',
    group: 'Adatbázis — olvasás',
    name: 'Számlák (admin)',
    description: 'Az Elszámolás oldal számlái.',
    async run() {
      if (!authState.isAdmin) throw new SkipError('Csak adminnak');
      const list = await fs.getAllInvoices();
      return list.length ? `${plural(list.length, 'számla')}, legutóbbi: ${list[0].target_year}. ${MONTHS_HU[list[0].target_month - 1]} — ${formatHuf(list[0].amount)}` : 'Nincs számla';
    },
  },
  {
    id: 'db-settlements',
    group: 'Adatbázis — olvasás',
    name: 'Mentett elszámolások (admin)',
    description: 'Az elmentett havi elszámolások, és a legutóbbi részletei.',
    async run() {
      if (!authState.isAdmin) throw new SkipError('Csak adminnak');
      const list = await fs.getAllSettlements();
      if (list.length === 0) return 'Nincs mentett elszámolás';
      const full = await fs.getSettlement(list[0].year, list[0].month);
      assert(full, 'A legutóbbi elszámolás nem tölthető be');
      return `${plural(list.length, 'hónap')} · ${full.year}. ${full.monthName}: ${plural(full.perPerson.length, 'fő')}`;
    },
  },
  {
    id: 'db-mappings',
    group: 'Adatbázis — olvasás',
    name: 'Revolut név-párosítások (admin)',
    description: 'A Befizetések oldal párosításai.',
    async run() {
      if (!authState.isAdmin) throw new SkipError('Csak adminnak');
      return plural((await fs.getAllNameMappings()).length, 'párosítás');
    },
  },
  {
    id: 'db-config-logs',
    group: 'Adatbázis — olvasás',
    name: 'Beállítások és naplók (admin)',
    description: 'Az email beállítások és az app naplója olvasható.',
    async run() {
      if (!authState.isAdmin) throw new SkipError('Csak adminnak');
      await fs.getAppConfig();
      const logs = await fs.getAppLogs(20);
      const errors = logs.filter((l) => l.level === 'ERROR').length;
      return `Utolsó 20 naplóból ${plural(errors, 'hiba')}`;
    },
  },

  // ════════ Adatbázis írás ════════
  {
    id: 'db-ping',
    group: 'Adatbázis — írás',
    name: 'Írás · olvasás · törlés',
    description: 'Egy ideiglenes dokumentumot ír, visszaolvas és töröl (test_ping).',
    async run() {
      if (!authState.isAdmin) throw new SkipError('Csak adminnak');
      const t0 = performance.now();
      assert(await fs.pingFirestore(), 'A visszaolvasás nem sikerült');
      return `${Math.round(performance.now() - t0)} ms oda-vissza`;
    },
  },
  {
    id: 'db-logger',
    group: 'Adatbázis — írás',
    name: 'Naplózás',
    description: 'Egy "Diagnosztika ön-teszt" sort ír az app naplójába.',
    async run() {
      requireAuth();
      await logEvent('info', 'Diagnosztika ön-teszt', { source: 'selftest' });
      if (!authState.isAdmin) return 'Elküldve (visszaolvasni csak admin tud)';
      const logs = await fs.getAppLogs(5);
      assert(logs.some((l) => l.message === 'Diagnosztika ön-teszt'), 'A naplósor nem jelent meg');
      return 'Megjelent a naplóban';
    },
  },

  // ════════ Biztonsági szabályok (élő) ════════
  {
    id: 'sec-invalid-attendance',
    group: 'Biztonsági szabályok',
    name: 'Hibás jelenléti rekord tiltva',
    description: 'Érvénytelen státuszú ("Talán") rekordot a szerver nem enged menteni.',
    async run() {
      return expectDenied(
        () => addDoc(collection(db, fs.COLLECTIONS.ATTENDANCE), { name: '__selftest__', status: 'Talán', event_date: '1999-01-05', mode: 'valós' }),
        async (ref) => deleteDoc(ref as Parameters<typeof deleteDoc>[0]),
      );
    },
  },
  {
    id: 'sec-unknown-collection',
    group: 'Biztonsági szabályok',
    name: 'Ismeretlen kollekció tiltva',
    description: 'Szabály nélküli kollekcióhoz senki nem fér hozzá (admin sem).',
    async run() {
      return expectDenied(() => getDocs(collection(db, '__selftest_unknown__')));
    },
  },
  {
    id: 'sec-foreign-push',
    group: 'Biztonsági szabályok',
    name: 'Más nevében nem lehet push-ra feliratkozni',
    description: 'Más email címével push feliratkozást a szerver nem enged létrehozni.',
    async run() {
      requireAuth();
      return expectDenied(
        () => addDoc(collection(db, 'push_subscriptions'), { memberId: '__selftest__', memberEmail: 'valaki-mas@example.com', token: '__selftest__' }),
        async (ref) => deleteDoc(ref as Parameters<typeof deleteDoc>[0]),
      );
    },
  },
  {
    id: 'sec-finance-for-non-admin',
    group: 'Biztonsági szabályok',
    name: 'Pénzügy csak adminnak',
    description: 'Nem adminként a számlák nem olvashatók (adminként kihagyva).',
    async run() {
      requireAuth();
      if (authState.isAdmin) throw new SkipError('Adminként nem ellenőrizhető — szerkesztőként futtasd');
      return expectDenied(() => getDocs(query(collection(db, fs.COLLECTIONS.INVOICES), limit(1))));
    },
  },

  // ════════ Adatminőség ════════
  {
    id: 'data-member-emails',
    group: 'Adatminőség',
    name: 'Tagok email címei',
    description: 'Nincs nagybetűs, szóközös vagy duplikált email (ezek miatt a belépés duplikált tagot hozhat létre).',
    async run() {
      requireAuth();
      invalidateAll();
      const members = await fs.getAllMembers();
      const bad = members.filter((m) => m.email && m.email !== m.email.trim().toLowerCase());
      const seen = new Map<string, string[]>();
      for (const m of members) {
        const e = m.email.trim().toLowerCase();
        if (e) seen.set(e, [...(seen.get(e) ?? []), m.name]);
      }
      const dups = [...seen.entries()].filter(([, names]) => names.length > 1);
      const problems = [
        ...bad.map((m) => `${m.name}: "${m.email}" nem kisbetűs`),
        ...dups.map(([e, names]) => `${e} többször: ${names.join(', ')}`),
      ];
      assert(problems.length === 0, problems.join(' · '));
      const noEmail = members.filter((m) => !m.email).length;
      return noEmail ? `Rendben · ${plural(noEmail, 'tagnak')} nincs email címe` : 'Rendben';
    },
  },
  {
    id: 'data-member-names',
    group: 'Adatminőség',
    name: 'Tagnevek',
    description: 'Nincs üres, szóközzel kezdődő/végződő vagy duplikált tagnév.',
    async run() {
      requireAuth();
      const members = await fs.getAllMembers();
      const problems: string[] = [];
      const seen = new Set<string>();
      for (const m of members) {
        if (!m.name.trim()) problems.push(`üres név (${m.email || m.id})`);
        else if (m.name !== m.name.trim()) problems.push(`"${m.name}" szóközzel`);
        const key = m.name.trim().toLowerCase();
        if (key && seen.has(key)) problems.push(`"${m.name}" duplikált`);
        seen.add(key);
      }
      assert(problems.length === 0, problems.join(' · '));
      return 'Rendben';
    },
  },
  {
    id: 'data-attendance-duplicates',
    group: 'Adatminőség',
    name: 'Duplikált jelentkezések',
    description: 'Ugyanaz a név ugyanarra a napra többször "Jön" — a legutóbbi 9 alkalomban.',
    async run() {
      const dates = new Set(pastTuesdaysForDisplay(9));
      const snap = await getDocs(query(collection(db, fs.COLLECTIONS.ATTENDANCE), where('event_date', 'in', [...dates])));
      const counts = new Map<string, number>();
      snap.forEach((d) => {
        const x = d.data();
        if (x.status !== 'Yes' || (x.mode ?? '').toString().toLowerCase() === 'teszt') return;
        const key = `${x.event_date} · ${(x.name ?? '').toString().trim()}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      });
      const dups = [...counts.entries()].filter(([, n]) => n > 1);
      assert(dups.length === 0, `Duplikált: ${dups.map(([k, n]) => `${k} (${n}×)`).join(', ')} — nem okoz hibás létszámot, de takarítható`);
      return `${plural(snap.size, 'rekord')}, nincs duplikátum`;
    },
  },
  {
    id: 'data-attendance-names',
    group: 'Adatminőség',
    name: 'Szóközös nevek a jelenlétben',
    description: 'Szóközzel kezdődő/végződő név a legutóbbi 9 alkalomban (régen ez okozta, hogy nem lehetett törölni).',
    async run() {
      const dates = pastTuesdaysForDisplay(9);
      const snap = await getDocs(query(collection(db, fs.COLLECTIONS.ATTENDANCE), where('event_date', 'in', dates)));
      const bad = new Set<string>();
      snap.forEach((d) => {
        const n = (d.data().name ?? '').toString();
        if (n !== n.trim()) bad.add(`"${n}"`);
      });
      assert(bad.size === 0, [...bad].join(', '));
      return 'Rendben';
    },
  },
  {
    id: 'data-invoices',
    group: 'Adatminőség',
    name: 'Számlák érvényessége (admin)',
    description: 'Minden számlának van pozitív összege, érvényes hónapja, és nincs két számla ugyanarra a hónapra.',
    async run() {
      if (!authState.isAdmin) throw new SkipError('Csak adminnak');
      const list = await fs.getAllInvoices();
      const problems: string[] = [];
      const seen = new Set<string>();
      for (const i of list) {
        const key = `${i.target_year}-${i.target_month}`;
        if (!(i.amount > 0)) problems.push(`${key}: összeg ${i.amount}`);
        if (i.target_month < 1 || i.target_month > 12) problems.push(`${i.id}: hónap ${i.target_month}`);
        if (seen.has(key)) problems.push(`${key}: duplikált számla`);
        seen.add(key);
      }
      assert(problems.length === 0, problems.join(' · '));
      return `${plural(list.length, 'számla')} rendben`;
    },
  },

  // ════════ Logika ebben a böngészőben ════════
  {
    id: 'logic-dates',
    group: 'Számítások (ebben a böngészőben)',
    name: 'Dátumok és keddek',
    description: 'A magyar idő és a kedd-számítás helyes ebben a böngészőben.',
    async run() {
      const today = todayInHungary();
      assert(/^\d{4}-\d{2}-\d{2}$/.test(today), `Hibás mai dátum: ${today}`);
      const dates = pastTuesdaysForDisplay(9);
      assert(dates.every((d) => weekdayOf(d) === 2), 'Nem minden dátum kedd');
      assert(getTuesdaysInMonth(2026, 3).length === 5, '2026 márciusában 5 kedd van');
      return `Ma: ${today}`;
    },
  },
  {
    id: 'logic-format',
    group: 'Számítások (ebben a böngészőben)',
    name: 'Magyar formázás',
    description: 'Összegek és dátumok formázása (a böngésző nyelvi adataitól függ).',
    async run() {
      assert(formatHuf(85_200) === '85 200 Ft', `formatHuf(85200) = "${formatHuf(85_200)}"`);
      const long = formatDateHuLong('2026-05-12');
      assert(long === '2026. május 12., kedd', `Dátum: "${long}"`);
      return `${formatHuf(103_520)} · ${long}`;
    },
  },
  {
    id: 'logic-accounting',
    group: 'Számítások (ebben a böngészőben)',
    name: 'Havi elszámolás',
    description: 'Mintaadaton: a fejenkénti összegek pontosan kiadják a számlát.',
    async run() {
      const r = calculateMonthlyAccounting(
        { id: 'x', inv_date: '2026-06-02', target_year: 2026, target_month: 5, amount: 103_520 },
        [
          { name: 'A', status: 'Yes', event_date: '2026-05-05', mode: 'valós' },
          { name: 'B', status: 'Yes', event_date: '2026-05-05', mode: 'valós' },
          { name: 'A', status: 'Yes', event_date: '2026-05-12', mode: 'valós' },
          { name: 'C', status: 'Yes', event_date: '2026-05-19', mode: 'valós' },
          { name: 'B', status: 'Yes', event_date: '2026-05-26', mode: 'valós' },
          { name: 'C', status: 'Yes', event_date: '2026-05-26', mode: 'valós' },
          { name: 'C', status: 'No', event_date: '2026-05-26', mode: 'valós' },
        ],
        new Map(),
        MONTHS_HU,
      );
      const total = r.perPerson.reduce((s, p) => s + p.amount, 0);
      assert(Math.abs(total - 103_520) < 0.01, `Összeg ${total} ≠ 103 520`);
      const c = r.perPerson.find((p) => p.name === 'C');
      assert(c?.count === 1, 'A "No" nem írta felül a "Yes"-t');
      return r.perPerson.map((p) => `${p.name}: ${formatHuf(p.amount)}`).join(' · ');
    },
  },
  {
    id: 'logic-revolut',
    group: 'Számítások (ebben a böngészőben)',
    name: 'Revolut kivonat feldolgozás',
    description: 'Minta CSV beolvasása és befizetés-párosítás.',
    async run() {
      const csv = 'Típus;Leírás;Összeg;Állapot\nÁTUTALÁS;Átutalás tőle: KISS JÁNOS;6900,00;ELVÉGEZVE\nKÁRTYA;Tesco;-500,00;ELVÉGEZVE';
      const p = parseRevolutCsv(csv);
      assert(!p.error, p.error ?? '');
      assert(p.transactions.length === 1 && p.transactions[0].amount === 6900, 'Hibás feldolgozás');
      const m = matchPayments([{ name: 'János Kiss', count: 3, amount: 6900 }], p.transactions, new Map(), 500);
      assert(m.results[0].status === 'paid', `Párosítás: ${m.results[0].status}`);
      return 'Feldolgozás ✓ · párosítás ✓';
    },
  },
  {
    id: 'logic-cost',
    group: 'Számítások (ebben a böngészőben)',
    name: 'Költségbecslés',
    description: 'A Profil oldal becslése (16 000 Ft/óra, 1,5 óra, 12 fő).',
    async run() {
      const e = estimateCost(4, 2026);
      assert(e.precise === 8000 && e.simple === 9200, `Kapott: ${e.precise} / ${e.simple}`);
      return `4 alkalom ≈ ${formatHuf(e.precise)}`;
    },
  },

  // ════════ Exportok ════════
  {
    id: 'export-pdf',
    group: 'Exportok',
    name: 'PDF elszámolás',
    description: 'Elkészül egy minta PDF (a letöltés nem indul el).',
    async run() {
      const { generateSettlementPdf } = await import('./pdf');
      const blob = await generateSettlementPdf({
        year: 2026, monthName: 'Május',
        perPerson: [{ name: 'Teszt Elek', count: 2, amount: 4600 }, { name: 'Kőrösi Dóra', count: 1, amount: 2300 }],
      });
      const head = await blob.slice(0, 5).text();
      assert(head === '%PDF-', `Nem PDF: "${head}"`);
      return `${(blob.size / 1024).toFixed(1)} KB`;
    },
  },
  {
    id: 'export-excel',
    group: 'Exportok',
    name: 'Excel elszámolás',
    description: 'Elkészül egy minta .xlsx, és visszaolvasva helyes (a letöltés nem indul el).',
    async run() {
      const { generateSettlementExcel } = await import('./excel');
      const blob = await generateSettlementExcel({
        year: 2026, monthName: 'Május',
        perPerson: [{ name: 'Teszt Elek', count: 2, amount: 4600 }],
        breakdown: [{ date: '2026-05-05', costPerSession: 25_880, attendeeCount: 8, costPerPerson: 3235 }],
      });
      const XLSX = await import('xlsx');
      const wb = XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: 'array' });
      assert(wb.SheetNames.join(',') === 'Összesítő,Bontás', `Lapok: ${wb.SheetNames.join(',')}`);
      const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Összesítő'], { header: 1 });
      assert(JSON.stringify(rows.at(-1)) === '["Összesen",2,4600]', `Összesen sor: ${JSON.stringify(rows.at(-1))}`);
      return `${(blob.size / 1024).toFixed(1)} KB · 2 lap`;
    },
  },

  // ════════ Értesítések ════════
  {
    id: 'push-supported',
    group: 'Értesítések',
    name: 'Push támogatás',
    description: 'Ez a böngésző tud push értesítést fogadni (iPhone-on csak telepített appként).',
    async run() {
      if (!(await isPushSupported())) throw new SkipError('Ez a böngésző nem támogatja (iPhone-on add a Főképernyőhöz)');
      return 'Támogatott';
    },
  },
  {
    id: 'push-permission',
    group: 'Értesítések',
    name: 'Értesítési engedély',
    description: 'A böngésző engedélyezte az értesítéseket ennek az oldalnak.',
    async run() {
      const p = currentPermission();
      if (p === 'default') throw new SkipError('Még nem kért engedélyt — a Jelenlét oldalon kapcsold be');
      assert(p === 'granted', 'Letiltva — a böngésző beállításaiban engedélyezd');
      return 'Engedélyezve';
    },
  },
  {
    id: 'push-sw',
    group: 'Értesítések',
    name: 'Push service worker',
    description: 'A Firebase üzenetküldő service worker regisztrálva van.',
    async run() {
      if (!('serviceWorker' in navigator)) throw new SkipError('Nincs service worker támogatás');
      if (currentPermission() !== 'granted') throw new SkipError('Nincs értesítési engedély');
      const reg = await navigator.serviceWorker.getRegistration('/firebase-cloud-messaging-push-scope');
      assert(reg, 'Nincs regisztrálva — kapcsold ki-be az értesítéseket a Jelenlét oldalon');
      return reg.active ? 'Aktív' : 'Regisztrálva';
    },
  },
  {
    id: 'push-subscriptions',
    group: 'Értesítések',
    name: 'Saját feliratkozott eszközök',
    description: 'A fiókodhoz tartozó, push-ra feliratkozott eszközök.',
    async run() {
      const email = requireAuth();
      const me = await fs.getMemberByEmail(email);
      if (!me) throw new SkipError('Nincs tag-rekord');
      const subs = await getMySubscriptions(me.id, me.email);
      const enabled = subs.filter((s) => s.enabled);
      if (subs.length === 0) throw new SkipError('Egy eszköz sincs feliratkozva');
      return `${enabled.length}/${subs.length} engedélyezve: ${enabled.map((s) => s.device).join(', ') || '–'}`;
    },
  },

  // ════════ Cloud Functions ════════
  {
    id: 'fn-test-push-reachable',
    group: 'Cloud Functions',
    name: 'Push függvény elérhető',
    description: 'A sendTestPush függvény fut és ellenőrzi a bemenetet (szándékosan üres kéréssel — nem küld semmit).',
    async run() {
      if (!authState.isAdmin) throw new SkipError('Csak adminnak');
      const fn = httpsCallable(getFunctions(app, 'europe-west1'), 'sendTestPush');
      try {
        await fn({ memberId: '' });
      } catch (e) {
        assert(errCode(e) === 'functions/invalid-argument', `Váratlan hiba: ${errCode(e) || String(e)}`);
        return 'Fut, a bejelentkezést és a bemenetet ellenőrzi ✓';
      }
      throw new Error('Üres kérésre nem adott hibát');
    },
  },
  {
    id: 'fn-billing-reachable',
    group: 'Cloud Functions',
    name: 'Email függvény elérhető',
    description: 'A sendBillingEmails függvény fut (szándékosan hibás kéréssel — nem küld emailt).',
    async run() {
      if (!authState.isAdmin) throw new SkipError('Csak adminnak');
      const fn = httpsCallable(getFunctions(app, 'europe-west1'), 'sendBillingEmails');
      try {
        await fn({ year: 2026, monthName: 'Teszt', personal: [] });
      } catch (e) {
        assert(errCode(e) === 'functions/invalid-argument', `Váratlan hiba: ${errCode(e) || String(e)}`);
        return 'Fut, a bejelentkezést és a bemenetet ellenőrzi ✓';
      }
      throw new Error('Üres kérésre nem adott hibát');
    },
  },
  {
    id: 'fn-send-test-push',
    group: 'Cloud Functions',
    name: 'Teszt push küldése magamnak',
    description: 'VALÓDI push értesítést küld a saját eszközeidre.',
    manual: true,
    async run() {
      if (!authState.isAdmin) throw new SkipError('Csak adminnak');
      const me = await fs.getMemberByEmail(requireAuth());
      if (!me) throw new SkipError('Nincs tag-rekord');
      const { sendTestPush } = await import('./notifications');
      const r = await sendTestPush(me.id);
      if (r.devices.length === 0) throw new SkipError('Nincs feliratkozott eszközöd');
      assert(r.sent > 0, `Egy eszközre sem ment ki: ${r.devices.map((d) => `${d.device}: ${d.reason}`).join(', ')}`);
      return `${r.sent}/${r.devices.length} eszközre elküldve`;
    },
  },
  {
    id: 'fn-send-test-email',
    group: 'Cloud Functions',
    name: 'Teszt email küldése magamnak',
    description: 'VALÓDI teszt elszámolás emailt küld a saját címedre.',
    manual: true,
    async run() {
      if (!authState.isAdmin) throw new SkipError('Csak adminnak');
      const to = requireAuth();
      const { sendBillingEmails } = await import('./email');
      const r = await sendBillingEmails({ year: 2026, monthName: 'Teszt hónap', personal: [{ to, name: 'Teszt Felhasználó', count: 3, amount: 6900 }] });
      assert(r.personalSent === 1, `Nem ment ki: ${r.personalFailed[0]?.reason ?? 'ismeretlen hiba'}`);
      return `Elküldve: ${to}`;
    },
  },
];

/** Egy teszt futtatása időméréssel és időkorláttal. */
export async function runSelfTest(t: SelfTest, timeoutMs = 20_000): Promise<TestResult> {
  const t0 = performance.now();
  try {
    const detail = await Promise.race([
      t.run(),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`Időtúllépés (${timeoutMs / 1000} mp)`)), timeoutMs)),
    ]);
    return { status: 'pass', detail: detail || undefined, ms: Math.round(performance.now() - t0) };
  } catch (e) {
    const ms = Math.round(performance.now() - t0);
    if (e instanceof SkipError) return { status: 'skip', detail: e.message, ms };
    const msg = e instanceof Error ? e.message : String(e);
    return { status: 'fail', detail: msg, ms };
  }
}

/** A csoportok sorrendben. */
export function groupTests(tests: SelfTest[] = TESTS): { group: string; tests: SelfTest[] }[] {
  const out: { group: string; tests: SelfTest[] }[] = [];
  for (const t of tests) {
    let g = out.find((x) => x.group === t.group);
    if (!g) out.push((g = { group: t.group, tests: [] }));
    g.tests.push(t);
  }
  return out;
}
