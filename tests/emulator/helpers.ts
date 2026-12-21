/**
 * Közös segédek az emulátoros tesztekhez.
 *
 * Ezek a tesztek a Firestore EMULÁTORON futnak (helyi, eldobható adatbázis),
 * soha nem az éles adatbázison. Futtatás: `npm run test:emulator`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
  type RulesTestContext,
} from '@firebase/rules-unit-testing';
import type { Firestore } from 'firebase/firestore';

export const PROJECT_ID = 'demo-ropi-test';

export const USERS = {
  admin: { uid: 'admin-uid', email: 'markigergely1@gmail.com' },
  admin2: { uid: 'admin2-uid', email: 'AnnemaryAF@gmail.com' }, // nagybetűvel is admin
  editor: { uid: 'editor-uid', email: 'domokos.csenge2000@gmail.com' },
  member: { uid: 'member-uid', email: 'jatekos@example.com' },
  other: { uid: 'other-uid', email: 'masik@example.com' },
} as const;

export type Role = keyof typeof USERS | 'anon' | 'unverifiedAdmin';

function hostAndPort(): { host: string; port: number } {
  const raw = process.env.FIRESTORE_EMULATOR_HOST;
  if (!raw) {
    throw new Error(
      'Nem fut a Firestore emulátor. Indítsd így: `npm run test:emulator` ' +
        '(az elindítja az emulátort és lefuttatja a teszteket).',
    );
  }
  const [host, port] = raw.split(':');
  return { host, port: Number(port) };
}

export async function createEnv(): Promise<RulesTestEnvironment> {
  return initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      ...hostAndPort(),
      rules: readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf8'),
    },
  });
}

/** Egy adott szerepkörű felhasználó Firestore-ja (a security rules érvényesek rá). */
export function ctx(env: RulesTestEnvironment, role: Role): RulesTestContext {
  if (role === 'anon') return env.unauthenticatedContext();
  if (role === 'unverifiedAdmin') {
    return env.authenticatedContext('unverified-uid', { email: USERS.admin.email, email_verified: false });
  }
  const u = USERS[role];
  return env.authenticatedContext(u.uid, { email: u.email, email_verified: true });
}

export function dbFor(env: RulesTestEnvironment, role: Role): Firestore {
  return ctx(env, role).firestore() as unknown as Firestore;
}

/** Adatfeltöltés a szabályok megkerülésével (teszt előkészítéshez). */
export async function seed(
  env: RulesTestEnvironment,
  fn: (db: Firestore) => Promise<void>,
): Promise<void> {
  await env.withSecurityRulesDisabled(async (c) => {
    await fn(c.firestore() as unknown as Firestore);
  });
}
