import { describe, it, expect } from 'vitest';
import { groupByPayer, legacyGuestName, normalizeAttendeeName, normalizePersonRows } from '../../src/lib/guests';

const row = (name: string, count: number, amount: number) => ({ name, count, amount });

describe('vendégnevek', () => {
  it('a régi formát az egységesre alakítja, mást csak trimmel', () => {
    expect(normalizeAttendeeName('Lea Plank vendége (Zoé)')).toBe('Lea Plank - Zoé');
    expect(normalizeAttendeeName(' Lea Plank - Zoé ')).toBe('Lea Plank - Zoé');
    expect(normalizeAttendeeName(' Lea Plank ')).toBe('Lea Plank');
  });

  it('legacyGuestName: oda-vissza alakítható, nem vendégre null', () => {
    expect(normalizeAttendeeName(legacyGuestName('Lea Plank - Zoé')!)).toBe('Lea Plank - Zoé');
    expect(legacyGuestName('Lea Plank')).toBeNull();
  });

  it('az azonossá váló sorokat összevonja', () => {
    expect(normalizePersonRows([row('A vendége (B)', 1, 100), row('A - B', 2, 200)])).toEqual([row('A - B', 3, 300)]);
  });
});

describe('groupByPayer', () => {
  it('a vendégek díja a meghívóé', () => {
    expect(groupByPayer([row('Lea', 2, 4000), row('Lea - Zoé', 1, 2000), row('Máté', 1, 2000)])).toEqual([
      { name: 'Lea', ownCount: 2, ownAmount: 4000, guests: [row('Zoé', 1, 2000)], count: 3, amount: 6000 },
      { name: 'Máté', ownCount: 1, ownAmount: 2000, guests: [], count: 1, amount: 2000 },
    ]);
  });

  it('a vendég díja akkor sem vész el, ha a meghívó nem volt jelen', () => {
    expect(groupByPayer([row('Lea - Zoé', 1, 2000)])).toMatchObject([{ name: 'Lea', ownAmount: 0, amount: 2000 }]);
  });
});
