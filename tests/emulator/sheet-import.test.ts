/** A heti táblázat-import a Firestore emulátoron (Admin SDK-val, ahogy a Cloud Functionben fut). */
import { createRequire } from 'node:module';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { describeResult, importAttendance } from '../../functions/src/sheetImport';
import { createEnv, PROJECT_ID } from './helpers';

// A firebase-admin csak a functions/ csomagban van telepítve
const requireFn = createRequire(new URL('../../functions/package.json', import.meta.url));
const { initializeApp, deleteApp } = requireFn('firebase-admin/app');
const { getFirestore } = requireFn('firebase-admin/firestore');

const HEADER = ['week_start', 'message_date', 'heart_count', 'csenge_counted', 'total_count', 'heart_givers', 'attendees'];
const sheet = (names: string, total = '3', week = '2026-12-28') => [HEADER, [week, '', '', '', total, '', names]];
const THURSDAY = '2026-12-31';
const DATE = '2026-12-29';

let env: RulesTestEnvironment;
let app: unknown;
let db: any;

beforeAll(async () => {
  env = await createEnv();
  app = initializeApp({ projectId: PROJECT_ID }, 'sheet-import');
  db = getFirestore(app);
});
beforeEach(async () => {
  await env.clearFirestore();
  await db.collection('members').add({ name: 'Csenge Domokos', active: true });
  await add('Laci Márki', '2026-12-15');
});
afterAll(async () => {
  await deleteApp(app);
  await env.cleanup();
});

const add = (name: string, event_date: string, status = 'Yes', mode = 'valós') =>
  db.collection('attendance_records').add({ name, event_date, status, mode });
const namesOn = async (date: string): Promise<string[]> =>
  (await db.collection('attendance_records').where('event_date', '==', date).get()).docs
    .filter((d: any) => d.get('status') === 'Yes')
    .map((d: any) => d.get('name'))
    .sort();

describe('heti táblázat-import', () => {
  it('a két nappal korábbi keddre írja fel a résztvevőket, az app szerinti nevükön', async () => {
    const r = await importAttendance(db, sheet('Domokos Csenge; Szabolcs Páva; Új Ember'), THURSDAY);
    expect(r).toMatchObject({ outcome: 'imported', date: DATE, sheetCount: 3, totalCount: 3 });
    expect(await namesOn(DATE)).toEqual(['Csenge Domokos', 'Domokos Kadosa - Szabi', 'Új Ember']);
    const doc = (await db.collection('attendance_records').where('event_date', '==', DATE).limit(1).get()).docs[0];
    expect(doc.data()).toMatchObject({ status: 'Yes', mode: 'valós', source: 'sheet' });
    expect(describeResult(r)).toEqual({
      level: 'WARNING',
      message: `Táblázat-import ${DATE}: 3 fő felírva; ismeretlen név, ellenőrizd: Új Ember`,
    });
  });

  it('másodszorra nem ír semmit, így az admin javítása megmarad', async () => {
    const values = sheet('Domokos Csenge; Márki Laci', '2');
    expect(describeResult(await importAttendance(db, values, THURSDAY)).level).toBe('INFO');
    const laci = await db.collection('attendance_records')
      .where('event_date', '==', DATE).where('name', '==', 'Laci Márki').get();
    await laci.docs[0].ref.delete();
    expect((await importAttendance(db, values, THURSDAY)).outcome).toBe('already-imported');
    expect(await namesOn(DATE)).toEqual(['Csenge Domokos']);
  });

  it('két egyszerre induló futás sem duplikál', async () => {
    const values = sheet('Domokos Csenge; Márki Laci', '2');
    const results = await Promise.all([
      importAttendance(db, values, THURSDAY),
      importAttendance(db, values, THURSDAY),
    ]);
    expect(results.map((r) => r.outcome).sort()).toEqual(['already-imported', 'imported']);
    expect(await namesOn(DATE)).toEqual(['Csenge Domokos', 'Laci Márki']);
  });

  it('a kézzel felvitt jelenlétet és a „nem jött” jelölést békén hagyja', async () => {
    await add('Laci Márki', DATE);
    await add('Csenge Domokos', DATE, 'No');
    await add('Lea Plank', DATE, 'Yes', 'teszt'); // teszt rekord nem számít
    const r = await importAttendance(db, sheet('Domokos Csenge; Márki Laci; Lea Plank'), THURSDAY);
    expect(r).toMatchObject({
      plan: { add: ['Lea Plank'], alreadyPresent: ['Laci Márki'], declined: ['Csenge Domokos'] },
    });
  });

  it('lemondott, hiányzó, üres és 2026-12-29 előtti hétnél nem ír', async () => {
    const outcome = async (values: unknown[][], today = THURSDAY) => {
      const r = await importAttendance(db, values, today);
      return `${r.outcome} ${describeResult(r).level}`;
    };
    expect(await outcome(sheet('X Y', '1', '2026-12-21'))).toBe('no-row WARNING');
    expect(await outcome(sheet('', '0'))).toBe('empty-row WARNING');
    expect(await outcome(sheet('X Y', '1', '2026-12-21'), '2026-12-25')).toBe('too-early INFO');
    await db.collection('cancelled_sessions').add({ date: DATE });
    expect(await outcome(sheet('X Y'))).toBe('cancelled INFO');
    expect(await namesOn(DATE)).toEqual([]);
    // Nincs „kész” jel, tehát egy később pótolt sor még betölthető
    expect((await db.collection('sheet_imports').get()).size).toBe(0);
  });
});
