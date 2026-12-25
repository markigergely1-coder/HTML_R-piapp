/**
 * Közös konfiguráció a Cloud Functions-höz.
 */

// Admin emailek (whitelist) — szinkron a frontend `auth.ts`-szel
export const ADMIN_EMAILS = new Set([
  'markigergely1@gmail.com',
  'annemaryaf@gmail.com',
]);

/**
 * Amíg csak admin rögzíthet jelenlétet, a keddi „Még nem jelentkeztél” emlékeztető
 * szünetel (a tagok úgysem tudnának jelentkezni).
 * Szinkronban a frontend `src/lib/registration.ts` azonos nevű értékével!
 */
export const REGISTRATION_ADMIN_ONLY: boolean = true;
