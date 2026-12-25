# Tesztek

## Futtatás

| Parancs | Mit futtat | Kell hozzá |
|---|---|---|
| `npm test` | Frontend logika + Cloud Functions logika (gyors, ~5 mp) | semmi |
| `npm run test:unit` | Csak a frontend logika (`tests/unit`) | semmi |
| `npm run test:functions` | Csak a Cloud Functions logika (`functions/test`) | semmi |
| `npm run test:rules` | Firestore biztonsági szabályok, szerepkörönként | Java + Firebase CLI |
| `npm run test:db` | Az app adatbázis-rétege (`src/lib/firestore.ts`) valódi szabályokkal | Java + Firebase CLI |
| `npm run test:emulator` | `test:rules` + `test:db` együtt | Java + Firebase CLI |
| `npm run test:all` | **Minden teszt** | Java + Firebase CLI |
| `npm run test:watch` | Figyelő mód: mentéskor újrafut | semmi |
| `npm run check` | Svelte / TypeScript típusellenőrzés | semmi |

Egy fájl vagy egy teszt külön:

```
npx vitest run dates              # minden fájl, aminek a nevében "dates" van
npx vitest run tests/unit/revolut.test.ts
npx vitest run -t "csendes órák"  # név szerint
```

Az emulátoros tesztek egy helyi, eldobható adatbázison futnak (`demo-ropi-test`),
**soha nem az éles adatokon**. A `npm run test:*` parancsok maguk indítják és állítják le az emulátort.

## Mi hol van

- `tests/unit/` — dátumok, költség, havi elszámolás, Revolut CSV + befizetés-párosítás,
  cache, téma, beépített böngésző felismerés, PDF/Excel export, az ön-teszt motor,
  valamint konzisztencia-ellenőrzés (az admin/szerkesztő listák egyeznek-e az appban,
  a `firestore.rules`-ban és a Cloud Functions-ben).
- `functions/test/` — számla összeg kiolvasása (a valódi `Terembérlet.pdf`-fel is),
  a számla hónapja, push döntés (csendes órák, beállítások), email sablonok.
- `tests/emulator/rules.test.ts` — minden kollekció × minden szerepkör (vendég, tag, szerkesztő, admin).
- `tests/emulator/firestore-lib.test.ts` — az app saját adatbázis-függvényei, szerepkörönként.
- `functions/test/sheetParsing.test.ts`, `tests/emulator/sheet-import.test.ts` — a heti táblázat-import:
  melyik kedd, névegyeztetés, illetve hogy nem duplikál és nem írja felül az adminok javításait.

## Élő tesztek az appban

A **Diagnosztika → 🧪 Tesztek** fül (`#/diagnostics?tab=tests`) a böngészőben, az éles appon
ellenőrzi a kapcsolatot, a jogokat, a szabályokat, az adatminőséget, az exportokat és a
push értesítéseket. Az adatokon nem változtat; a valódi push / email küldés csak kézi
kattintásra fut. Új élő teszt: `src/lib/selfTests.ts` → `TESTS` lista.
