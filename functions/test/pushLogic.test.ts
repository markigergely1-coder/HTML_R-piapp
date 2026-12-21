import { describe, it, expect } from 'vitest';
import {
  isInQuietHours,
  pushDecision,
  isStaleTokenError,
  countUniqueNames,
  getHungaryTimeHHmm,
  todayInHungary,
  FULL_TEAM_SIZE,
  type MemberNotificationPrefs,
} from '../src/pushLogic';

function prefs(over: Partial<MemberNotificationPrefs> = {}): MemberNotificationPrefs {
  return {
    enabled: true,
    events: { tuesdayReminder: true, cancellation: true, fullTeam: true, newRegistration: false, payment: true },
    reminderTime: '09:00',
    quietHours: { enabled: false, from: '22:00', to: '07:00' },
    ...over,
  };
}
const quiet = (from: string, to: string) => prefs({ quietHours: { enabled: true, from, to } });

describe('isInQuietHours (csendes órák)', () => {
  it('kikapcsolt csendes óráknál soha nem csendes', () => {
    expect(isInQuietHours(prefs(), '23:30')).toBe(false);
  });

  it.each([
    ['22:00', true], // kezdete beleszámít
    ['23:59', true],
    ['00:00', true],
    ['06:59', true],
    ['07:00', false], // vége már nem
    ['12:00', false],
    ['21:59', false],
  ])('éjszakán átívelő 22:00–07:00 ablak, %s → %s', (time, expected) => {
    expect(isInQuietHours(quiet('22:00', '07:00'), time)).toBe(expected);
  });

  it.each([
    ['12:59', false],
    ['13:00', true],
    ['14:30', true],
    ['15:00', false],
  ])('nappali 13:00–15:00 ablak, %s → %s', (time, expected) => {
    expect(isInQuietHours(quiet('13:00', '15:00'), time)).toBe(expected);
  });
});

describe('pushDecision', () => {
  it('beállítások nélkül nem küld', () => {
    expect(pushDecision(undefined, 'cancellation', '12:00')).toEqual({ send: false, reason: 'no-prefs' });
  });

  it('ha a push ki van kapcsolva, nem küld', () => {
    expect(pushDecision(prefs({ enabled: false }), 'cancellation', '12:00')).toEqual({ send: false, reason: 'disabled' });
  });

  it('ha az adott esemény ki van kapcsolva, nem küld', () => {
    expect(pushDecision(prefs(), 'newRegistration', '12:00')).toEqual({ send: false, reason: 'event-off' });
  });

  it('csendes órákban nem küld', () => {
    expect(pushDecision(quiet('22:00', '07:00'), 'fullTeam', '23:00')).toEqual({ send: false, reason: 'quiet-hours' });
  });

  it('minden rendben → küld', () => {
    expect(pushDecision(quiet('22:00', '07:00'), 'tuesdayReminder', '09:00')).toEqual({ send: true });
  });
});

describe('isStaleTokenError', () => {
  it.each([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
    'messaging/invalid-argument',
  ])('%s → halott token (törlendő)', (code) => {
    expect(isStaleTokenError(code)).toBe(true);
  });

  it.each(['messaging/internal-error', 'messaging/server-unavailable', 'messaging/quota-exceeded', ''])(
    '%s → átmeneti hiba, a tokent megtartjuk',
    (code) => {
      expect(isStaleTokenError(code)).toBe(false);
    },
  );
});

describe('countUniqueNames (8 fős csapat számlálás)', () => {
  it('a duplikátumokat és a szóközöket nem számolja kétszer', () => {
    expect(countUniqueNames(['Anna', 'Anna', ' Anna ', 'Béla'])).toBe(2);
  });

  it('az üres / hiányzó neveket kihagyja', () => {
    expect(countUniqueNames(['', '   ', null, undefined, 'Cili'])).toBe(1);
  });

  it('a csapatlétszám 8', () => {
    expect(FULL_TEAM_SIZE).toBe(8);
    expect(countUniqueNames(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'h'])).toBe(FULL_TEAM_SIZE);
  });
});

describe('magyar idő', () => {
  it('HH:mm formátum, téli/nyári idő', () => {
    expect(getHungaryTimeHHmm(new Date('2026-01-15T08:05:00Z'))).toBe('09:05');
    expect(getHungaryTimeHHmm(new Date('2026-07-15T08:05:00Z'))).toBe('10:05');
    expect(getHungaryTimeHHmm(new Date('2026-07-15T22:30:00Z'))).toBe('00:30');
  });

  it('mai dátum magyar idő szerint', () => {
    expect(todayInHungary(new Date('2026-05-11T22:30:00Z'))).toBe('2026-05-12');
    expect(todayInHungary(new Date('2026-05-11T21:59:00Z'))).toBe('2026-05-11');
  });
});
