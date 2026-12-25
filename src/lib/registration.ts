/**
 * Ki rögzíthet jelenlétet?
 *
 * Átmenetileg csak admin: a jelentkezés a csoportban, szívecskével történik, és
 * a heti táblázatból kerül be. Ez csak a felületet rejti el; a tényleges tiltás a
 * firestore.rules `canRegister()` függvénye. A kettőt a functions/src/config.ts
 * azonos nevű értékével (keddi emlékeztető) együtt kell átállítani.
 */
import { authState } from './auth.svelte';

export const REGISTRATION_ADMIN_ONLY = true;

export function canRegister(): boolean {
  return !REGISTRATION_ADMIN_ONLY || authState.isAdmin;
}
