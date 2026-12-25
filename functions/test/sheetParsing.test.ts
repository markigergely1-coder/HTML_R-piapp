import { describe, it, expect } from 'vitest';
import {
  addDays,
  findWeek,
  lastTuesday,
  matchName,
  matchingGuest,
  parseSheet,
  parseSheetDate,
  planImport,
} from '../src/sheetParsing';

const HEADER = ['week_start', 'message_date', 'heart_count', 'csenge_counted', 'total_count', 'heart_givers', 'attendees'];
const KNOWN = [
  'Dóri Békási', 'Océane Olivier', 'Áron Szabó', 'Csanád Laczkó', 'Detti Szabó', 'Csenge Domokos',
  'Anna Sengler', 'Flóra', 'Boti', 'Laci Márki', 'László Márki', 'Domokos Kadosa', 'Gergely Márki',
  'Annamária Földváry', 'Máté Plank', 'Máté Lajer', 'Békási Andris', 'Lea Plank', 'Pavicic Péter',
  'Domokos Kadosa - Szabi', 'Dóri Békási - Andris',
];

describe('lastTuesday (melyik alkalomra vonatkozik)', () => {
  it.each([
    ['2026-12-31', '2026-12-29'], // csütörtök → két nappal korábban
    ['2027-01-07', '2027-01-05'],
    ['2026-12-29', '2026-12-29'], // kedden: aznap
    ['2026-12-28', '2026-12-22'], // hétfőn: az előző heti
    ['2027-04-01', '2027-03-30'], // óraátállítás hete
  ])('%s → %s', (today, expected) => expect(lastTuesday(today)).toBe(expected));

  it('addDays átlép hónapot és évet', () => {
    expect(addDays('2026-12-28', 6)).toBe('2027-01-03');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });
});

describe('parseSheetDate', () => {
  it.each([
    ['2026-12-14', '2026-12-14'],
    ['2026. 12. 14.', '2026-12-14'],
    ['2026.12.14.', '2026-12-14'],
    ['2026/1/5', '2026-01-05'],
    ['2026-12-14T00:00:00Z', '2026-12-14'],
    ['2026-02-31', null],
    ['12/14/2026', null],
    ['', null],
    [undefined, null],
  ])('%s → %s', (raw, expected) => expect(parseSheetDate(raw)).toBe(expected));
});

describe('parseSheet + findWeek', () => {
  const rows = [
    HEADER,
    ['2026-12-14', '2026-12-16', '2', 'TRUE', '3', 'A B; C D', 'A B; C D;  E   F ; '],
    [],
    ['2026-12-21', '2026-12-23', '1', 'TRUE', 'kb. 2', 'A B', 'A B; A B\nC D'],
  ];

  it('kiolvassa a heteket, a neveket és a létszámot', () => {
    expect(parseSheet(rows)).toEqual([
      { weekStart: '2026-12-14', attendees: ['A B', 'C D', 'E F'], totalCount: 3 },
      { weekStart: '2026-12-21', attendees: ['A B', 'C D'], totalCount: null },
    ]);
  });

  it('az oszlopok sorrendje nem számít, a fejléc neve igen', () => {
    expect(parseSheet([['Attendees ', 'WEEK_START'], ['X Y', '2026-12-28']])).toEqual([
      { weekStart: '2026-12-28', attendees: ['X Y'], totalCount: null },
    ]);
    expect(() => parseSheet([['hét', 'nevek']])).toThrow(/Hiányzó oszlop/);
    expect(() => parseSheet([])).toThrow(/üres/);
  });

  it('a játék hetének sorát adja; több sornál az utolsót, hiányzónál null-t', () => {
    const weeks = parseSheet([...rows, ['2026-12-21', '', '', '', '', '', 'Javított Név']]);
    expect(findWeek(weeks, '2026-12-15')?.attendees).toHaveLength(3);
    expect(findWeek(weeks, '2026-12-22')?.attendees).toEqual(['Javított Név']);
    expect(findWeek(weeks, '2026-12-29')).toBeNull();
    expect(findWeek(weeks, '2026-12-08')).toBeNull();
  });
});

describe('matchName (Facebook-név → az appban használt név)', () => {
  it.each([
    ['Mate Plank', 'Máté Plank'], // ékezet
    ['Márki Laci', 'Laci Márki'], // szórend; nem László Márki!
    ['László Márki', 'László Márki'],
    ['Kadosa Domokos', 'Domokos Kadosa'],
    ['Domokos Csenge', 'Csenge Domokos'],
    ['Annamari Földváry', 'Annamária Földváry'], // becenév
    ['András Békási', 'Békási Andris'],
    ['Bernadett Szabó', 'Detti Szabó'],
    ['Flóra Takács', 'Flóra'],
    ['Boti Kovács', 'Boti'], // csak keresztnévvel felvett tag
    ['Peter Pavicic', 'Pavicic Péter'],
    ['Szabolcs Páva', 'Domokos Kadosa - Szabi'], // egyeztetett vendég → a meghívóé a díja
    ['Páva Szabolcs', 'Domokos Kadosa - Szabi'],
    ['Szabolcs Kiss', null], // ismeretlen: nem találgatunk vendégre
    ['Gergely Kovács', null], // azonos keresztnév nem elég
    ['Anna Szabó', null],
  ])('%s → %s', (raw, expected) => expect(matchName(raw, KNOWN)).toBe(expected));

  it('becenévnél kétértelmű találatot nem választ', () => {
    expect(matchName('Laszlo Kiss', ['Laci Kiss', 'Kiss Laci '])).toBeNull();
  });
});

describe('matchingGuest', () => {
  const day = ['Dóri Békási - Andris', 'Domokos Kadosa - Szabi', 'Lea Plank - Péter'];
  it('felismeri a már vendégként felírt embert', () => {
    expect(matchingGuest('András Békási', day, true)).toBe('Dóri Békási - Andris');
    expect(matchingGuest('Szabolcs Kiss', day, false)).toBe('Domokos Kadosa - Szabi');
  });
  it('ismert tagot nem hagy ki egy azonos keresztnevű vendég miatt', () => {
    expect(matchingGuest('Péter Pavicic', day, true)).toBeNull();
  });
});

describe('planImport', () => {
  const yes = (name: string) => ({ name, status: 'Yes' });

  it('üres alkalomra mindenkit felír, az ismeretlent jelzi', () => {
    const plan = planImport(['Domokos Csenge', 'Mate Plank', 'Szabolcs Páva', 'Új Ember'], KNOWN, []);
    expect(plan).toEqual({
      add: ['Csenge Domokos', 'Máté Plank', 'Domokos Kadosa - Szabi', 'Új Ember'],
      alreadyPresent: [],
      declined: [],
      unknown: ['Új Ember'],
    });
  });

  it.each(['Domokos Kadosa - Szabi', 'Domokos Kadosa - Szabolcs', 'Szabolcs Páva'])(
    'az egyeztetett vendéget nem írja fel újra, ha már fent van így: %s',
    (existing) => {
      const plan = planImport(['Szabolcs Páva', 'Kadosa Domokos'], KNOWN, [yes(existing)]);
      expect(plan.add).toEqual(['Domokos Kadosa']);
      expect(plan.alreadyPresent).toEqual(['Domokos Kadosa - Szabi']);
    },
  );

  it('nem duplikál, és nem írja felül a „nem jött” jelölést', () => {
    const plan = planImport(
      ['Márki Laci', 'András Békási', 'Kadosa Domokos', 'Lea Plank', 'Plank Lea'],
      KNOWN,
      [yes('Laci Márki'), yes('Dóri Békási - Andris'), { name: 'Domokos Kadosa', status: 'No' }],
    );
    expect(plan.add).toEqual(['Lea Plank']);
    expect(plan.alreadyPresent).toEqual(['Laci Márki', 'Békási Andris']);
    expect(plan.declined).toEqual(['Domokos Kadosa']);
    expect(plan.unknown).toEqual([]);
  });
});
