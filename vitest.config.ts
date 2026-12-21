import { defineConfig } from 'vitest/config';

/**
 * Három teszt-csoport (projekt), külön és együtt is futtatható:
 *   npm test                  → unit + functions (gyors, nem kell emulator)
 *   npm run test:unit         → csak a frontend logika (src/lib)
 *   npm run test:functions    → csak a Cloud Functions logika
 *   npm run test:emulator     → security rules + adatbázis réteg a Firestore emulátoron
 *   npm run test:all          → minden (emulátort is indít)
 * Egyetlen fájl / teszt:  npx vitest run tests/unit/dates.test.ts
 *                          npx vitest run -t "csendes órák"
 */
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'functions',
          include: ['functions/test/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'emulator',
          include: ['tests/emulator/**/*.test.ts'],
          environment: 'node',
          // Az emulátor egy közös adatbázis → a fájlok ne fussanak párhuzamosan
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
