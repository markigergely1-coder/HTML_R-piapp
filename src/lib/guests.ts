/**
 * Vendégek kezelése — egységes névformátum és fizetők szerinti összesítés.
 *
 * A vendég jelenléti neve: "Meghívó - Vendég". A Jelenlét oldal korábban
 * "Meghívó vendége (Vendég)" formában mentett; ezeket beolvasáskor alakítjuk át,
 * így a régi rekordok is a meghívóhoz tartoznak (az adatbázist nem írjuk át).
 */

import type { SettlementPersonRow } from './firestore';

const SEPARATOR = ' - ';
const LEGACY_GUEST = /^(.+?) vendége \((.+)\)$/;

export function guestAttendanceName(host: string, guest: string): string {
  return `${host.trim()}${SEPARATOR}${guest.trim()}`;
}

/** Trimmel, és a régi "X vendége (Y)" formát "X - Y"-ra alakítja. */
export function normalizeAttendeeName(raw: string): string {
  const name = raw.trim();
  const m = LEGACY_GUEST.exec(name);
  return m ? guestAttendanceName(m[1]!, m[2]!) : name;
}

/** "X - Y" → a régi "X vendége (Y)" forma; nem vendég névnél null. */
export function legacyGuestName(name: string): string | null {
  const idx = name.indexOf(SEPARATOR);
  return idx < 0 ? null : `${name.slice(0, idx)} vendége (${name.slice(idx + SEPARATOR.length)})`;
}

/** Normalizálja a sorok nevét, az így azonossá váló sorokat összevonja. */
export function normalizePersonRows(rows: SettlementPersonRow[]): SettlementPersonRow[] {
  const byName = new Map<string, SettlementPersonRow>();
  for (const row of rows) {
    const name = normalizeAttendeeName(row.name);
    const existing = byName.get(name);
    if (existing) {
      existing.count += row.count;
      existing.amount += row.amount;
    } else {
      byName.set(name, { ...row, name });
    }
  }
  return [...byName.values()];
}

export interface Payer {
  name: string;
  ownCount: number;
  ownAmount: number;
  guests: SettlementPersonRow[];
  /** Saját + vendégek */
  count: number;
  amount: number;
}

/**
 * Fizetők szerint összesít: a vendégek díja a meghívóé. Akkor is, ha a meghívó
 * maga egyszer sem volt jelen (különben a vendég díja elveszne).
 */
export function groupByPayer(rows: SettlementPersonRow[]): Payer[] {
  const payers = new Map<string, Payer>();
  for (const row of rows) {
    const idx = row.name.indexOf(SEPARATOR);
    const payerName = idx < 0 ? row.name : row.name.slice(0, idx);
    let payer = payers.get(payerName);
    if (!payer) {
      payer = { name: payerName, ownCount: 0, ownAmount: 0, guests: [], count: 0, amount: 0 };
      payers.set(payerName, payer);
    }
    if (idx < 0) {
      payer.ownCount += row.count;
      payer.ownAmount += row.amount;
    } else {
      payer.guests.push({ ...row, name: row.name.slice(idx + SEPARATOR.length) });
    }
    payer.count += row.count;
    payer.amount += row.amount;
  }
  return [...payers.values()];
}
