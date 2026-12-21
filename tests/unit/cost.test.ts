import { describe, it, expect } from 'vitest';
import { estimateCost, formatHuf, formatNumber } from '../../src/lib/cost';

describe('estimateCost', () => {
  it('2024-ig 14 000 Ft/óra díjjal számol', () => {
    const e = estimateCost(4, 2024);
    expect(e.hourlyRate).toBe(14_000);
    expect(e.duration).toBe(1.5);
    expect(e.avgAttendees).toBe(12);
    expect(e.costPerSessionPrecise).toBe(1750); // 14000 × 1.5 / 12
    expect(e.precise).toBe(7000);
    expect(e.simple).toBe(9200); // 4 × 2300
  });

  it('2025-től 16 000 Ft/óra díjjal számol', () => {
    const e = estimateCost(4, 2025);
    expect(e.hourlyRate).toBe(16_000);
    expect(e.costPerSessionPrecise).toBe(2000);
    expect(e.precise).toBe(8000);
  });

  it('megadott átlaglétszámot használ', () => {
    const e = estimateCost(2, 2026, 10);
    expect(e.avgAttendees).toBe(10);
    expect(e.costPerSessionPrecise).toBe(2400);
    expect(e.precise).toBe(4800);
  });

  it.each([0, -3, undefined])('érvénytelen átlaglétszám (%s) esetén 12 főt feltételez', (avg) => {
    expect(estimateCost(1, 2026, avg as number | undefined).avgAttendees).toBe(12);
  });

  it('0 alkalom → 0 Ft', () => {
    const e = estimateCost(0, 2026);
    expect(e.precise).toBe(0);
    expect(e.simple).toBe(0);
  });
});

describe('formatHuf', () => {
  it.each([
    [85_200, '85 200 Ft'],
    [1_000_000, '1 000 000 Ft'],
    [0, '0 Ft'],
    [1500, '1500 Ft'], // a magyar formátum 4 jegyűt nem csoportosít
    [1234.6, '1235 Ft'], // kerekít
    [99_999.4, '99 999 Ft'],
  ])('%s → "%s"', (n, expected) => {
    expect(formatHuf(n)).toBe(expected);
  });

  it('sima szóközt használ (nem nem-törő szóközt)', () => {
    expect(formatHuf(123_456)).not.toMatch(/[\u00a0\u202f]/);
  });
});

describe('formatNumber', () => {
  it('Ft nélkül formáz', () => {
    expect(formatNumber(85_200)).toBe('85 200');
    expect(formatNumber(12.5)).toBe('13');
  });
});
