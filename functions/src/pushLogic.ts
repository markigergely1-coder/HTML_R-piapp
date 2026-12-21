/**
 * Push értesítések tiszta döntési logikája (FCM / Firestore nélkül tesztelhető).
 */

export interface MemberNotificationPrefs {
  enabled: boolean;
  events: {
    tuesdayReminder: boolean;
    cancellation: boolean;
    fullTeam: boolean;
    newRegistration: boolean;
    payment: boolean;
  };
  reminderTime: string;
  quietHours: { enabled: boolean; from: string; to: string };
}

export type EventKey = keyof MemberNotificationPrefs['events'];

/** Ennyi egyedi "Yes" névnél küldünk "Megvan a csapat" értesítést. */
export const FULL_TEAM_SIZE = 8;

/** Magyar idő "HH:mm" formában. */
export function getHungaryTimeHHmm(now: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Budapest',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return fmt.format(now); // "HH:mm"
}

/** Mai dátum magyar idő szerint "YYYY-MM-DD" formában. */
export function todayInHungary(now: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Budapest',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(now); // "YYYY-MM-DD"
}

/** A jelenlegi idő benne van-e a csendes órák intervallumban?
 *  Kezeli az éjszakai átívelést (pl. 22:00–07:00). */
export function isInQuietHours(prefs: MemberNotificationPrefs, currentHHmm: string): boolean {
  if (!prefs.quietHours.enabled) return false;
  const { from, to } = prefs.quietHours;
  // Ha from < to: normál ablak (pl. 13:00-15:00)
  // Ha from > to: éjszakai átívelés (pl. 22:00-07:00)
  if (from <= to) {
    return currentHHmm >= from && currentHHmm < to;
  }
  return currentHHmm >= from || currentHHmm < to;
}

/**
 * Kaphat-e push-t a tag erre az eseményre most?
 * Visszaadja az okot is, ha nem (naplózáshoz / tesztekhez).
 */
export function pushDecision(
  prefs: MemberNotificationPrefs | undefined,
  eventKey: EventKey,
  currentHHmm: string,
): { send: true } | { send: false; reason: 'no-prefs' | 'disabled' | 'event-off' | 'quiet-hours' } {
  if (!prefs) return { send: false, reason: 'no-prefs' };
  if (!prefs.enabled) return { send: false, reason: 'disabled' };
  if (!prefs.events[eventKey]) return { send: false, reason: 'event-off' };
  if (isInQuietHours(prefs, currentHHmm)) return { send: false, reason: 'quiet-hours' };
  return { send: true };
}

/** Ezeknél az FCM hibakódoknál a token halott → töröljük a feliratkozást. */
export function isStaleTokenError(code: string): boolean {
  return (
    code === 'messaging/registration-token-not-registered' ||
    code === 'messaging/invalid-registration-token' ||
    code === 'messaging/invalid-argument'
  );
}

/** Egyedi (trim-elt, nem üres) nevek száma — duplikátum védelem a 8 fős számláláshoz. */
export function countUniqueNames(names: unknown[]): number {
  const set = new Set<string>();
  for (const n of names) {
    const name = (n ?? '').toString().trim();
    if (name) set.add(name);
  }
  return set.size;
}
