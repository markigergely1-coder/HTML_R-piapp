import { describe, it, expect } from 'vitest';
import { calculateMonthlyAccounting } from '../../src/lib/accounting';
import { MONTHS_HU } from '../../src/lib/config';
import type { Invoice, RawAttendance, CancelledSession } from '../../src/lib/firestore';

// 2026. május keddjei: 05, 12, 19, 26
const invoice = (amount: number, year = 2026, month = 5) =>
  ({ id: 'inv1', inv_date: `${year}-06-02`, target_year: year, target_month: month, amount, filename: 'x.pdf' }) as unknown as Invoice;

const yes = (name: string, date: string, mode = 'valós'): RawAttendance => ({ name, status: 'Yes', event_date: date, mode });
const no = (name: string, date: string): RawAttendance => ({ name, status: 'No', event_date: date, mode: 'valós' });
const none = new Map<string, CancelledSession>();

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('calculateMonthlyAccounting', () => {
  it('egyenlően osztja el az alkalom díját a résztvevők között', () => {
    const att = [
      yes('Anna', '2026-05-05'), yes('Béla', '2026-05-05'), yes('Cili', '2026-05-05'), yes('Dani', '2026-05-05'),
      yes('Anna', '2026-05-12'), yes('Béla', '2026-05-12'),
      yes('Anna', '2026-05-19'),
      yes('Anna', '2026-05-26'), yes('Béla', '2026-05-26'),
    ];
    const r = calculateMonthlyAccounting(invoice(100_000), att, none, MONTHS_HU);

    expect(r.monthName).toBe('Május');
    expect(r.year).toBe(2026);
    expect(r.sessionDates).toEqual(['2026-05-05', '2026-05-12', '2026-05-19', '2026-05-26']);
    expect(r.breakdown.map((b) => b.costPerSession)).toEqual([25_000, 25_000, 25_000, 25_000]);
    expect(r.breakdown.map((b) => b.attendeeCount)).toEqual([4, 2, 1, 2]);
    expect(r.breakdown.map((b) => b.costPerPerson)).toEqual([6250, 12_500, 25_000, 12_500]);

    const anna = r.perPerson.find((p) => p.name === 'Anna')!;
    expect(anna.count).toBe(4);
    expect(anna.amount).toBe(6250 + 12_500 + 25_000 + 12_500);
    const dani = r.perPerson.find((p) => p.name === 'Dani')!;
    expect(dani).toEqual({ name: 'Dani', count: 1, amount: 6250 });
  });

  it('a befizetendők összege pontosan kiadja a számlát (ha minden alkalomra jött valaki)', () => {
    const att = [
      yes('Anna', '2026-05-05'), yes('Béla', '2026-05-05'), yes('Cili', '2026-05-05'),
      yes('Anna', '2026-05-12'), yes('Dani', '2026-05-12'), yes('Emma', '2026-05-12'), yes('Feri', '2026-05-12'),
      yes('Béla', '2026-05-19'), yes('Gabi', '2026-05-19'),
      yes('Cili', '2026-05-26'), yes('Hanna', '2026-05-26'), yes('Ivó', '2026-05-26'),
    ];
    const r = calculateMonthlyAccounting(invoice(103_520), att, none, MONTHS_HU);
    expect(sum(r.perPerson.map((p) => p.amount))).toBeCloseTo(103_520, 6);
  });

  it('a "No" felülírja a "Yes"-t ugyanarra a napra', () => {
    const att = [yes('Anna', '2026-05-05'), yes('Béla', '2026-05-05'), no('Béla', '2026-05-05')];
    const r = calculateMonthlyAccounting(invoice(40_000), att, none, MONTHS_HU);
    expect(r.breakdown[0].attendeeCount).toBe(1);
    expect(r.perPerson.map((p) => p.name)).toEqual(['Anna']);
  });

  it('a lemondott alkalmakat kihagyja, a díj a maradék alkalmakra oszlik', () => {
    const cancelled = new Map<string, CancelledSession>([['2026-05-19', { date: '2026-05-19', reason: 'terem zárva' }]]);
    const att = [yes('Anna', '2026-05-05'), yes('Anna', '2026-05-12'), yes('Anna', '2026-05-19'), yes('Anna', '2026-05-26')];
    const r = calculateMonthlyAccounting(invoice(90_000), att, cancelled, MONTHS_HU);
    expect(r.sessionDates).toEqual(['2026-05-05', '2026-05-12', '2026-05-26']);
    expect(r.breakdown.every((b) => b.costPerSession === 30_000)).toBe(true);
    expect(r.perPerson).toEqual([{ name: 'Anna', count: 3, amount: 90_000 }]);
  });

  it('teszt módú rekordokat figyelmen kívül hagy', () => {
    const att = [yes('Anna', '2026-05-05'), yes('Teszt Elek', '2026-05-05', 'teszt'), yes('Nagy', '2026-05-05', 'TESZT')];
    const r = calculateMonthlyAccounting(invoice(40_000), att, none, MONTHS_HU);
    expect(r.perPerson.map((p) => p.name)).toEqual(['Anna']);
  });

  it('a hónapon kívüli és nem keddi dátumokat figyelmen kívül hagy', () => {
    const att = [yes('Anna', '2026-04-28'), yes('Anna', '2026-06-02'), yes('Anna', '2026-05-06')];
    const r = calculateMonthlyAccounting(invoice(40_000), att, none, MONTHS_HU);
    expect(r.perPerson).toEqual([]);
  });

  it('a neveket trim-eli, az üres neveket kihagyja', () => {
    const att = [yes('  Anna ', '2026-05-05'), yes('Anna', '2026-05-05'), yes('   ', '2026-05-05')];
    const r = calculateMonthlyAccounting(invoice(40_000), att, none, MONTHS_HU);
    expect(r.breakdown[0].attendeeCount).toBe(1);
    expect(r.perPerson).toEqual([{ name: 'Anna', count: 1, amount: 10_000 }]);
  });

  it('a vendégek ("Anna - Kati") külön sorban szerepelnek', () => {
    const att = [yes('Anna', '2026-05-05'), yes('Anna - Kati', '2026-05-05')];
    const r = calculateMonthlyAccounting(invoice(40_000), att, none, MONTHS_HU);
    expect(r.perPerson.map((p) => p.name)).toEqual(['Anna', 'Anna - Kati']);
    expect(r.perPerson[1].amount).toBe(5000);
  });

  it('üres alkalomnál a fejenkénti díj 0 (nem NaN / Infinity)', () => {
    const r = calculateMonthlyAccounting(invoice(40_000), [], none, MONTHS_HU);
    expect(r.breakdown.every((b) => b.costPerPerson === 0 && b.attendeeCount === 0)).toBe(true);
    expect(r.perPerson).toEqual([]);
  });

  it('magyar ábécé szerint rendezi a személyeket', () => {
    const att = ['Zoli', 'Ádám', 'Éva', 'Béla', 'Csaba'].map((n) => yes(n, '2026-05-05'));
    const r = calculateMonthlyAccounting(invoice(50_000), att, none, MONTHS_HU);
    expect(r.perPerson.map((p) => p.name)).toEqual(['Ádám', 'Béla', 'Csaba', 'Éva', 'Zoli']);
  });

  it('hibát dob, ha minden alkalom le van mondva', () => {
    const cancelled = new Map(['2026-05-05', '2026-05-12', '2026-05-19', '2026-05-26'].map((d) => [d, { date: d }]));
    expect(() => calculateMonthlyAccounting(invoice(40_000), [], cancelled, MONTHS_HU)).toThrow(/Nincsenek érvényes edzésnapok/);
  });

  it('ismeretlen hónapnévnél tartalék nevet ad', () => {
    const r = calculateMonthlyAccounting(invoice(40_000), [], none, []);
    expect(r.monthName).toBe('5. hónap');
  });

  it('5 keddes hónapnál 5 részre oszt (2026. március)', () => {
    const r = calculateMonthlyAccounting(invoice(100_000, 2026, 3), [], none, MONTHS_HU);
    expect(r.sessionDates).toHaveLength(5);
    expect(r.breakdown[0].costPerSession).toBe(20_000);
  });
});
