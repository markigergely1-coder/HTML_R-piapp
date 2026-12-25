/**
 * Heti jelenlét-import: csütörtök hajnalban a Facebook AI által szerdánként
 * töltött Google-táblázatból felírja a két nappal korábbi keddi alkalom résztvevőit.
 *
 * - Csak hozzáad: nem töröl, nem ír felül "No"-t, nem hoz létre duplikátumot.
 * - Egy alkalmat egyszer importál (`sheet_imports/{dátum}`), így az adminok
 *   későbbi javításait nem írja vissza.
 * - Az eredmény a Diagnosztika → Logok fülön látszik (`app_logs`).
 *
 * A táblázatot a függvény saját szolgáltatásfiókja olvassa: azzal kell
 * megosztani (megtekintőként), és a projektben engedélyezni a Google Sheets API-t.
 * A táblázat azonosítója a functions/.env fájlban van (ATTENDANCE_SHEET_ID).
 */

import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineString } from 'firebase-functions/params';
import { getFirestore, FieldValue, type Firestore } from 'firebase-admin/firestore';
import { GoogleAuth } from 'google-auth-library';
import { todayInHungary } from './pushLogic';
import {
  addDays,
  findWeek,
  lastTuesday,
  parseSheet,
  planImport,
  type DayRecord,
  type ImportPlan,
} from './sheetParsing';

const ATTENDANCE_SHEET_ID = defineString('ATTENDANCE_SHEET_ID', {
  description: 'A heti jelenléti Google-táblázat azonosítója',
});

/** Az első importált alkalom — a korábbiakat az adminok már kézzel rögzítették. */
export const FIRST_IMPORTED_SESSION = '2026-12-29';
/** Ennyi napra visszamenőleg számít ismertnek, aki az appban már részt vett. */
const KNOWN_NAMES_DAYS = 180;

export type ImportResult =
  | { outcome: 'too-early' | 'already-imported' | 'cancelled' | 'no-row' | 'empty-row'; date: string; weeks: number }
  | { outcome: 'imported'; date: string; plan: ImportPlan; sheetCount: number; totalCount: number | null };

async function readSheet(sheetId: string): Promise<unknown[][]> {
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
  const client = await auth.getClient();
  // Munkalap-név nélkül az első látható munkalapot adja vissza
  const res = await client.request<{ values?: unknown[][] }>({
    url: `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/A:Z`,
  });
  return res.data.values ?? [];
}

/** Az import maga. A `values` a táblázat nyers tartalma, a `today` a futás napja. */
export async function importAttendance(
  db: Firestore,
  values: unknown[][],
  today: string,
): Promise<ImportResult> {
  const date = lastTuesday(today);
  const weeks = parseSheet(values);
  const skip = (outcome: 'too-early' | 'already-imported' | 'cancelled' | 'no-row' | 'empty-row'): ImportResult => ({
    outcome,
    date,
    weeks: weeks.length,
  });
  if (date < FIRST_IMPORTED_SESSION) return skip('too-early');

  const attendance = db.collection('attendance_records');
  const marker = db.collection('sheet_imports').doc(date);
  const [membersSnap, recentSnap] = await Promise.all([
    db.collection('members').get(),
    attendance.where('event_date', '>=', addDays(date, -KNOWN_NAMES_DAYS)).get(),
  ]);

  // Az appban leggyakrabban használt alak legyen elöl, utána a taglista
  const usage = new Map<string, number>();
  for (const doc of recentSnap.docs) {
    const name = String(doc.get('name') ?? '').trim();
    if (isRealRecord(doc.get('mode')) && name) usage.set(name, (usage.get(name) ?? 0) + 1);
  }
  const knownNames = [
    ...[...usage].sort((a, b) => b[1] - a[1]).map(([name]) => name),
    ...membersSnap.docs.map((d) => String(d.get('name') ?? '').trim()),
  ];

  return db.runTransaction(async (tx): Promise<ImportResult> => {
    // Az ütemező ritkán kétszer is elindíthatja ugyanazt a futást
    if ((await tx.get(marker)).exists) return skip('already-imported');
    const cancelled = await tx.get(db.collection('cancelled_sessions').where('date', '==', date).limit(1));
    if (!cancelled.empty) return skip('cancelled');

    const week = findWeek(weeks, date);
    if (!week) return skip('no-row');
    if (week.attendees.length === 0) return skip('empty-row');

    const daySnap = await tx.get(attendance.where('event_date', '==', date));
    const day: DayRecord[] = daySnap.docs
      .filter((d) => isRealRecord(d.get('mode')))
      .map((d) => ({ name: String(d.get('name') ?? '').trim(), status: String(d.get('status') ?? '').trim() }));
    const plan = planImport(week.attendees, knownNames, day);

    for (const name of plan.add) {
      tx.create(attendance.doc(), {
        name,
        status: 'Yes',
        event_date: date,
        mode: 'valós',
        source: 'sheet',
        timestamp: FieldValue.serverTimestamp(),
      });
    }
    tx.create(marker, { ...plan, week_start: week.weekStart, timestamp: FieldValue.serverTimestamp() });
    return {
      outcome: 'imported',
      date,
      plan,
      sheetCount: week.attendees.length,
      totalCount: week.totalCount,
    };
  });
}

function isRealRecord(mode: unknown): boolean {
  return String(mode ?? 'valós').toLowerCase() !== 'teszt';
}

/** Az eredmény egy naplósorként; WARNING, ha egy adminnak dolga lehet vele. */
export function describeResult(r: ImportResult): { level: 'INFO' | 'WARNING'; message: string } {
  if (r.outcome === 'imported') {
    const { plan } = r;
    const parts = [`Táblázat-import ${r.date}: ${plan.add.length} fő felírva`];
    if (plan.alreadyPresent.length) parts.push(`${plan.alreadyPresent.length} már fent volt`);
    if (plan.declined.length) parts.push(`„nem jött” jelölés miatt kihagyva: ${plan.declined.join(', ')}`);
    if (plan.unknown.length) parts.push(`ismeretlen név, ellenőrizd: ${plan.unknown.join(', ')}`);
    const mismatch = r.totalCount !== null && r.totalCount !== r.sheetCount;
    if (mismatch) parts.push(`a táblázat ${r.totalCount} főt ír, de ${r.sheetCount} név van benne`);
    const warn = mismatch || plan.unknown.length > 0 || plan.declined.length > 0;
    return { level: warn ? 'WARNING' : 'INFO', message: parts.join('; ') };
  }
  const reasons = {
    'too-early': `a táblázat olvasható (${r.weeks} hét), de az első importált alkalom: ${FIRST_IMPORTED_SESSION}`,
    'already-imported': 'ez az alkalom már be van töltve',
    cancelled: 'az alkalom le van mondva, nincs mit felírni',
    'no-row': 'nincs sor a táblázatban erre a hétre, a jelenlétet kézzel kell rögzíteni',
    'empty-row': 'a heti sorban nincs egy név sem, a jelenlétet kézzel kell rögzíteni',
  };
  const warn = r.outcome === 'no-row' || r.outcome === 'empty-row';
  return { level: warn ? 'WARNING' : 'INFO', message: `Táblázat-import ${r.date}: ${reasons[r.outcome]}` };
}

export const importAttendanceFromSheet = onSchedule(
  {
    schedule: '0 5 * * 4',
    timeZone: 'Europe/Budapest',
    region: 'europe-west1',
    timeoutSeconds: 120,
    retryCount: 2,
  },
  async () => {
    const db = getFirestore();
    const log = (level: string, message: string, details: unknown) =>
      db.collection('app_logs').add({
        level,
        message,
        user_name: 'táblázat-import',
        details,
        timestamp: FieldValue.serverTimestamp(),
      });

    let result: ImportResult;
    try {
      result = await importAttendance(db, await readSheet(ATTENDANCE_SHEET_ID.value()), todayInHungary());
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.error('[importAttendanceFromSheet]', err);
      await log('ERROR', `Táblázat-import sikertelen: ${reason}`, null);
      throw err; // az ütemező újrapróbálja
    }
    const { level, message } = describeResult(result);
    console.log(`[importAttendanceFromSheet] ${message}`);
    await log(level, message, result);
  },
);
