import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  todayInHungary,
  weekdayOf,
  addDays,
  generateTuesdayDates,
  upcomingTuesday,
  currentHourInHungary,
  pastTuesdaysForDisplay,
  formatDateHu,
  formatDateHuLong,
  formatMonthShortHu,
  dayOf,
  getTuesdaysInMonth,
} from '../../src/lib/dates';

/** Rögzíti a "most"-ot egy adott UTC időpontra. */
function setNow(isoUtc: string) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(isoUtc));
}

afterEach(() => {
  vi.useRealTimers();
});

const isTuesday = (d: string) => weekdayOf(d) === 2;

describe('todayInHungary', () => {
  it('YYYY-MM-DD formátumot ad', () => {
    expect(todayInHungary()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('magyar idő szerint vált napot (nyári idő, UTC+2)', () => {
    setNow('2026-05-11T22:30:00Z'); // Budapesten már május 12. 00:30
    expect(todayInHungary()).toBe('2026-05-12');
  });

  it('magyar idő szerint vált napot (téli idő, UTC+1)', () => {
    setNow('2026-01-14T22:59:00Z'); // Budapesten 23:59 → még 14-e
    expect(todayInHungary()).toBe('2026-01-14');
    setNow('2026-01-14T23:00:00Z'); // Budapesten 00:00 → már 15-e
    expect(todayInHungary()).toBe('2026-01-15');
  });

  it('szilveszter éjfélkor évet vált', () => {
    setNow('2025-12-31T23:30:00Z');
    expect(todayInHungary()).toBe('2026-01-01');
  });
});

describe('weekdayOf', () => {
  it.each([
    ['2026-05-10', 0], // vasárnap
    ['2026-05-11', 1], // hétfő
    ['2026-05-12', 2], // kedd
    ['2026-05-16', 6], // szombat
    ['2024-02-29', 4], // szökőnap, csütörtök
  ])('%s → %i', (date, expected) => {
    expect(weekdayOf(date)).toBe(expected);
  });
});

describe('addDays', () => {
  it.each([
    ['2026-05-12', 7, '2026-05-19'],
    ['2026-05-12', -7, '2026-05-05'],
    ['2026-05-12', 0, '2026-05-12'],
    ['2025-12-31', 1, '2026-01-01'], // évváltás
    ['2026-01-01', -1, '2025-12-31'],
    ['2024-02-28', 1, '2024-02-29'], // szökőév
    ['2025-02-28', 1, '2025-03-01'], // nem szökőév
    ['2026-03-28', 2, '2026-03-30'], // nyári időszámítás kezdete
    ['2026-10-24', 2, '2026-10-26'], // téli időszámítás kezdete
    ['2026-01-06', 364, '2027-01-05'],
  ])('%s %+i nap → %s', (start, days, expected) => {
    expect(addDays(start, days)).toBe(expected);
  });
});

describe('generateTuesdayDates', () => {
  it('szerdán: 8 múltbeli + 1 jövőbeli kedd, a tegnapival bezárólag', () => {
    setNow('2026-05-13T10:00:00Z'); // szerda
    const dates = generateTuesdayDates(8, 1);
    expect(dates).toHaveLength(9);
    expect(dates[7]).toBe('2026-05-12');
    expect(dates[8]).toBe('2026-05-19');
    expect(dates[0]).toBe('2026-03-24');
  });

  it('kedden a mai nap a "legutóbbi" kedd', () => {
    setNow('2026-05-12T08:00:00Z'); // kedd
    const dates = generateTuesdayDates(2, 1);
    expect(dates).toEqual(['2026-05-05', '2026-05-12', '2026-05-19']);
  });

  it('minden elem kedd, növekvő sorrendben, 7 napos lépéssel', () => {
    setNow('2026-08-01T12:00:00Z');
    const dates = generateTuesdayDates(10, 3);
    expect(dates).toHaveLength(13);
    dates.forEach((d) => expect(isTuesday(d)).toBe(true));
    for (let i = 1; i < dates.length; i++) {
      expect(addDays(dates[i - 1], 7)).toBe(dates[i]);
    }
  });

  it('0 múltbeli dátummal csak jövőbelit ad', () => {
    setNow('2026-05-13T10:00:00Z');
    expect(generateTuesdayDates(0, 2)).toEqual(['2026-05-19', '2026-05-26']);
  });
});

describe('upcomingTuesday', () => {
  it('kedden a mai napot adja, ha szerepel a listában', () => {
    setNow('2026-05-12T08:00:00Z');
    expect(upcomingTuesday(['2026-05-05', '2026-05-12', '2026-05-19'])).toBe('2026-05-12');
  });

  it('más napon a lista utolsó elemét adja', () => {
    setNow('2026-05-14T08:00:00Z'); // csütörtök
    expect(upcomingTuesday(['2026-05-12', '2026-05-19'])).toBe('2026-05-19');
  });
});

describe('currentHourInHungary', () => {
  it('télen UTC+1', () => {
    setNow('2026-01-15T10:00:00Z');
    expect(currentHourInHungary()).toBe(11);
  });

  it('nyáron UTC+2', () => {
    setNow('2026-07-15T10:00:00Z');
    expect(currentHourInHungary()).toBe(12);
  });

  it('0–23 közötti egész szám', () => {
    const h = currentHourInHungary();
    expect(Number.isInteger(h)).toBe(true);
    expect(h).toBeGreaterThanOrEqual(0);
    expect(h).toBeLessThanOrEqual(23);
  });
});

describe('pastTuesdaysForDisplay', () => {
  it('kedden 21:00 előtt még az előző kedd a legutóbbi', () => {
    setNow('2026-05-12T18:00:00Z'); // Budapest 20:00
    const dates = pastTuesdaysForDisplay(3);
    expect(dates).toEqual(['2026-04-21', '2026-04-28', '2026-05-05']);
  });

  it('kedden 21:00 után már a mai a legutóbbi', () => {
    setNow('2026-05-12T19:30:00Z'); // Budapest 21:30
    const dates = pastTuesdaysForDisplay(3);
    expect(dates).toEqual(['2026-04-28', '2026-05-05', '2026-05-12']);
  });

  it('szerdán a tegnapi kedd a legutóbbi', () => {
    setNow('2026-05-13T08:00:00Z');
    expect(pastTuesdaysForDisplay(1)).toEqual(['2026-05-12']);
  });

  it('alapból 9 keddet ad', () => {
    setNow('2026-05-13T08:00:00Z');
    const dates = pastTuesdaysForDisplay();
    expect(dates).toHaveLength(9);
    dates.forEach((d) => expect(isTuesday(d)).toBe(true));
  });
});

describe('magyar formázók', () => {
  it('formatDateHu: "2026. máj. 11."', () => {
    expect(formatDateHu('2026-05-11')).toBe('2026. máj. 11.');
  });

  it('formatDateHuLong: hónap teljes névvel és a hét napjával', () => {
    expect(formatDateHuLong('2026-05-11')).toBe('2026. május 11., hétfő');
    expect(formatDateHuLong('2026-05-12')).toContain('kedd');
  });

  it.each([
    ['2026-01-05', 'jan'],
    ['2026-03-03', 'márc'],
    ['2026-05-05', 'máj'],
    ['2026-09-01', 'szept'],
  ])('formatMonthShortHu(%s) → %s (pont nélkül)', (date, expected) => {
    expect(formatMonthShortHu(date)).toBe(expected);
  });

  it('dayOf: a hónap napja', () => {
    expect(dayOf('2026-05-01')).toBe(1);
    expect(dayOf('2026-05-31')).toBe(31);
  });
});

describe('getTuesdaysInMonth', () => {
  it.each([
    [2026, 5, ['2026-05-05', '2026-05-12', '2026-05-19', '2026-05-26']],
    [2026, 2, ['2026-02-03', '2026-02-10', '2026-02-17', '2026-02-24']],
    [2026, 3, ['2026-03-03', '2026-03-10', '2026-03-17', '2026-03-24', '2026-03-31']],
    [2025, 12, ['2025-12-02', '2025-12-09', '2025-12-16', '2025-12-23', '2025-12-30']],
  ])('%i. %i. hónap keddjei', (year, month, expected) => {
    expect(getTuesdaysInMonth(year, month)).toEqual(expected);
  });

  it('egy év összes hónapjában 4 vagy 5 kedd van, mind kedd', () => {
    let total = 0;
    for (let m = 1; m <= 12; m++) {
      const t = getTuesdaysInMonth(2026, m);
      expect([4, 5]).toContain(t.length);
      t.forEach((d) => expect(isTuesday(d)).toBe(true));
      total += t.length;
    }
    expect(total).toBe(52);
  });
});
