/**
 * Rendszeres játékosok — a Regisztráció oldalon ők kerülnek előre.
 */

/**
 * Akik a megadott alkalmak közül legalább `minSessions` alkalommal ott voltak,
 * a leggyakoribbal kezdve (azonos szám esetén névsorban).
 *
 * @param byDate alkalom → jelenlévők neve (`getAttendeesByDates` eredménye)
 * @param names  a választható nevek; a vendégek és a már nem listázottak kimaradnak
 */
export function regularPlayers(
  byDate: Map<string, string[]>,
  names: string[],
  minSessions = 3,
): string[] {
  const key = (n: string) => n.trim().toLowerCase();
  const counts = new Map<string, number>();
  for (const attendees of byDate.values()) {
    for (const n of new Set(attendees.map(key))) counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  const countOf = (n: string) => counts.get(key(n)) ?? 0;
  return names
    .filter((n) => countOf(n) >= minSessions)
    .sort((a, b) => countOf(b) - countOf(a) || a.localeCompare(b, 'hu'));
}
