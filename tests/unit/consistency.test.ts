/**
 * Konzisztencia-tesztek: ugyanaz az adat több helyen is szerepel (frontend,
 * Firestore rules, Cloud Functions) — ha valaki csak az egyiket írja át,
 * az app csendben elromlik. Ezek a tesztek ezt fogják meg.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname, '../..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf-8');

/** Egy kódrészletből kiszedi az idézőjeles email címeket. */
const emailsIn = (src: string) => [...src.matchAll(/'([^'\s]+@[^'\s]+)'/g)].map((m) => m[1].toLowerCase()).sort();

function block(src: string, start: RegExp, end = /\]/): string {
  const m = start.exec(src);
  if (!m) throw new Error(`Nem található: ${start}`);
  const rest = src.slice(m.index);
  return rest.slice(0, rest.search(end) + 1);
}

const authTs = read('src/lib/auth.svelte.ts');
const rules = read('firestore.rules');
const fnConfig = read('functions/src/config.ts');

const ADMINS_FRONTEND = emailsIn(block(authTs, /export const ADMIN_EMAILS/));
const EDITORS_FRONTEND = emailsIn(block(authTs, /export const EDITOR_EMAILS/));
const ADMINS_RULES = emailsIn(block(rules, /function isAdmin\(\)/, /\]/));
const EDITORS_RULES = emailsIn(block(rules, /function isEditor\(\)/, /\]/));
const ADMINS_FUNCTIONS = emailsIn(block(fnConfig, /ADMIN_EMAILS/));

describe('admin / szerkesztő listák szinkronban', () => {
  it('van legalább egy admin', () => {
    expect(ADMINS_FRONTEND.length).toBeGreaterThan(0);
  });

  it('frontend ADMIN_EMAILS = firestore.rules isAdmin()', () => {
    expect(ADMINS_RULES).toEqual(ADMINS_FRONTEND);
  });

  it('frontend ADMIN_EMAILS = Cloud Functions ADMIN_EMAILS', () => {
    expect(ADMINS_FUNCTIONS).toEqual(ADMINS_FRONTEND);
  });

  it('frontend EDITOR_EMAILS = firestore.rules isEditor()', () => {
    expect(EDITORS_RULES).toEqual(EDITORS_FRONTEND);
  });

  it('minden email kisbetűs (az összehasonlítás kisbetűsít)', () => {
    for (const src of [block(authTs, /export const ADMIN_EMAILS/), block(authTs, /export const EDITOR_EMAILS/)]) {
      for (const m of src.matchAll(/'([^'\s]+@[^'\s]+)'/g)) expect(m[1]).toBe(m[1].toLowerCase());
    }
  });
});

describe('jelenlét rögzítése', () => {
  it('a felület és a firestore.rules ugyanazoknak engedi', () => {
    const adminOnlyUi = /REGISTRATION_ADMIN_ONLY = true/.test(read('src/lib/registration.ts'));
    const adminOnlyRules = /function canRegister\(\) \{\s*return isAdmin\(\);\s*\}/.test(rules);
    expect(adminOnlyUi).toBe(adminOnlyRules);
  });

  it('a keddi emlékeztető pontosan addig szünetel, amíg a tagok nem jelentkezhetnek', () => {
    const adminOnlyUi = /REGISTRATION_ADMIN_ONLY = true/.test(read('src/lib/registration.ts'));
    const reminderPaused = /REGISTRATION_ADMIN_ONLY: boolean = true/.test(read('functions/src/config.ts'));
    expect(reminderPaused).toBe(adminOnlyUi);
  });

  it('minden jelenlét-írás a canRegister() ellenőrzésen megy át', () => {
    const b = block(rules, /match \/attendance_records\/\{doc\}/, /\n\s*\}/);
    const writes = b.split('allow ').slice(1).filter((s) => !s.startsWith('read'));
    expect(writes).toHaveLength(3);
    for (const w of writes) expect(w).toContain('canRegister()');
  });
});

describe('firestore.rules alapellenőrzések', () => {
  it('a pénzügyi kollekciók csak adminnak elérhetők', () => {
    for (const coll of ['invoices', 'settlements', 'revolut_name_mapping', 'app_config']) {
      const b = block(rules, new RegExp(`match /${coll}/\\{doc\\}`), /\n\s*\}/);
      expect(b, coll).toMatch(/allow read, write: if isAdmin\(\);/);
    }
  });

  it('az isEditor() az admint is magában foglalja', () => {
    expect(block(rules, /function isEditor\(\)/, /;\s*\}/)).toContain('isAdmin()');
  });
});

describe('Firestore kollekciónevek', () => {
  it('a frontend COLLECTIONS minden kollekciójára van szabály', () => {
    // A forrásból olvassuk (az importálás elindítaná a Firebase-t)
    const src = block(read('src/lib/firestore.ts'), /export const COLLECTIONS = \{/, /\}/);
    const names = [...src.matchAll(/:\s*'([a-z_]+)'/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThanOrEqual(9);
    for (const name of names) {
      expect(rules, `hiányzó szabály: ${name}`).toContain(`match /${name}/`);
    }
  });
});
