/**
 * Közös konfiguráció a Cloud Functions-höz.
 */

// Admin emailek (whitelist) — szinkron a frontend `auth.ts`-szel
export const ADMIN_EMAILS = new Set([
  'markigergely1@gmail.com',
  'annemaryaf@gmail.com',
]);
