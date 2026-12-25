/**
 * A heti Facebook-táblázat feldolgozásának tiszta logikája (hálózat és
 * Firestore nélkül tesztelhető). A beolvasás + írás: ./sheetImport.ts
 *
 * A táblázat oszlopai: week_start (a játék hetének hétfője), message_date,
 * heart_count, csenge_counted, total_count, heart_givers, attendees.
 * Az `attendees` már Csengét is tartalmazza, a nevek között ";" van.
 */

const GUEST_SEPARATOR = ' - ';

/**
 * Ha a táblázatban szereplő név se pontosan, se becézve nem egyezne. Az érték
 * lehet vendég is ("Meghívó - Vendég"): ilyenkor a díja a meghívóé.
 * A kulcs `exactKey` alakú: ékezet nélkül, kisbetűvel, a szavak ábécérendben.
 */
const ALIASES: Record<string, string> = {
  'flora takacs': 'Flóra', // az app is egy embernek veszi a kettőt
  'pava szabolcs': 'Domokos Kadosa - Szabi',
};

/** Becenév → teljes keresztnév (ékezet nélkül, kisbetűvel). */
const NICKNAMES: Record<string, string> = {
  andris: 'andras',
  annamari: 'annamaria',
  detti: 'bernadett',
  dori: 'dora',
  gergo: 'gergely',
  jancsi: 'janos',
  juli: 'julia',
  laci: 'laszlo',
  nori: 'nora',
  peti: 'peter',
  szabi: 'szabolcs',
};

// ─── Dátum ───

/** YYYY-MM-DD + napok (déli UTC-vel számolva, hogy az óraátállítás ne zavarjon). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** A `today` előtti (vagy aznapi) legutóbbi kedd. Csütörtökön: két nappal korábban. */
export function lastTuesday(today: string): string {
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay(); // 2 = kedd
  return addDays(today, -((weekday - 2 + 7) % 7));
}

/** "2026-12-14", "2026. 12. 14.", "2026/12/14" → "2026-12-14"; másra null. */
export function parseSheetDate(raw: unknown): string | null {
  const m = /^\s*(\d{4})\D{1,3}(\d{1,2})\D{1,3}(\d{1,2})(?!\d)/.exec(String(raw ?? ''));
  if (!m) return null;
  const date = `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  const parsed = new Date(`${date}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : null;
}

// ─── Táblázat ───

export interface SheetWeek {
  weekStart: string;
  attendees: string[];
  /** A táblázat saját létszáma — null, ha hiányzik vagy nem szám. */
  totalCount: number | null;
}

/** A nyers cellákból a heteket olvassa ki; az oszlopokat a fejléc neve alapján keresi. */
export function parseSheet(values: unknown[][]): SheetWeek[] {
  const header = (values[0] ?? []).map((h) => String(h ?? '').trim().toLowerCase());
  const col = {
    week: header.indexOf('week_start'),
    attendees: header.indexOf('attendees'),
    total: header.indexOf('total_count'),
  };
  if (col.week < 0 || col.attendees < 0) {
    throw new Error(`Hiányzó oszlop a táblázatban (week_start, attendees). Fejléc: ${header.join(', ') || 'üres'}`);
  }

  const weeks: SheetWeek[] = [];
  for (const row of values.slice(1)) {
    const weekStart = parseSheetDate(row[col.week]);
    if (!weekStart) continue;
    const names = String(row[col.attendees] ?? '')
      .split(/[;\n]/)
      .map((n) => n.trim().replace(/\s+/g, ' '))
      .filter(Boolean);
    const total = String(col.total < 0 ? '' : row[col.total] ?? '').trim();
    weeks.push({
      weekStart,
      attendees: [...new Set(names)],
      totalCount: /^\d+$/.test(total) ? Number(total) : null,
    });
  }
  return weeks;
}

/** Az a sor, amelyik hetébe a játék napja esik. Több ilyen sornál az utolsó (a javított). */
export function findWeek(weeks: SheetWeek[], sessionDate: string): SheetWeek | null {
  return (
    weeks.filter((w) => w.weekStart <= sessionDate && sessionDate <= addDays(w.weekStart, 6)).pop() ?? null
  );
}

// ─── Nevek ───

function tokens(name: string): string[] {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .sort();
}

const exactKey = (name: string) => tokens(name).join(' ');
const formalTokens = (name: string) => tokens(name).map((t) => NICKNAMES[t] ?? t);
const formalKey = (name: string) => formalTokens(name).sort().join(' ');

/**
 * A táblázatbeli név megfelelője az appban használt nevek között, vagy null.
 * Sorrend: ismert álnév → ékezet és szórend nélkül azonos → becézve azonos →
 * csak keresztnévvel felvett tag. Az utóbbi kettő csak akkor, ha egyértelmű.
 */
export function matchName(sheetName: string, knownNames: string[]): string | null {
  const key = exactKey(sheetName);
  if (ALIASES[key]) return ALIASES[key]!;

  const known = [...new Set(knownNames)].filter((n) => n && !n.includes(GUEST_SEPARATOR));
  const exact = known.find((n) => exactKey(n) === key);
  if (exact) return exact;

  const formal = known.filter((n) => formalKey(n) === formalKey(sheetName));
  if (formal.length === 1) return formal[0]!;

  const parts = formalTokens(sheetName);
  const single = known.filter((n) => tokens(n).length === 1 && parts.includes(formalTokens(n)[0]!));
  return formal.length === 0 && single.length === 1 ? single[0]! : null;
}

/**
 * Szerepel-e már vendégként az alkalmon? ("Dóri Békási - Andris" ↔ "András Békási")
 * Ismert tagnál (`isKnown`) az egyező keresztnév kevés: a vezetéknévnek a meghívóéval
 * kell egyeznie, különben egy azonos keresztnevű vendég miatt a tag kimaradna.
 */
export function matchingGuest(sheetName: string, dayNames: string[], isKnown: boolean): string | null {
  const parts = formalTokens(sheetName);
  return (
    dayNames.find((n) => {
      const idx = n.indexOf(GUEST_SEPARATOR);
      if (idx < 0) return false;
      const host = formalTokens(n.slice(0, idx));
      const guest = formalTokens(n.slice(idx + GUEST_SEPARATOR.length));
      if (guest.length === 0 || !guest.every((t) => parts.includes(t))) return false;
      return !isKnown || parts.every((t) => guest.includes(t) || host.includes(t));
    }) ?? null
  );
}

// ─── Terv ───

export interface DayRecord {
  name: string;
  status: string;
}

export interface ImportPlan {
  /** Ezeket a neveket kell felírni "jelen"-nek. */
  add: string[];
  /** Már fent vannak az alkalmon (saját néven vagy vendégként). */
  alreadyPresent: string[];
  /** Van "No" rekordjuk — azt nem írjuk felül. */
  declined: string[];
  /** Az appban nem ismert nevek — a táblázat szerinti alakban kerülnek fel. */
  unknown: string[];
}

export function planImport(attendees: string[], knownNames: string[], day: DayRecord[]): ImportPlan {
  const plan: ImportPlan = { add: [], alreadyPresent: [], declined: [], unknown: [] };
  const present = day.filter((r) => r.status === 'Yes').map((r) => r.name);
  const presentKeys = new Set(present.map(exactKey));
  const declinedKeys = new Set(day.filter((r) => r.status === 'No').map((r) => exactKey(r.name)));
  // Aki aznap fent van, az biztosan ismert név
  const known = [...knownNames, ...day.map((r) => r.name)];
  const handled = new Set<string>();

  for (const raw of attendees) {
    const match = matchName(raw, known);
    const name = match ?? raw;
    const key = exactKey(name);
    if (handled.has(key)) continue;
    handled.add(key);

    if (declinedKeys.has(key)) plan.declined.push(name);
    else if (presentKeys.has(key) || presentKeys.has(exactKey(raw)) || matchingGuest(name, present, match !== null)) plan.alreadyPresent.push(name);
    else {
      plan.add.push(name);
      if (!match) plan.unknown.push(name);
    }
  }
  return plan;
}
