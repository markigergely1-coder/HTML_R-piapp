import { describe, it, expect } from 'vitest';
import { getInitials, getAvatarColor } from '../../src/lib/avatar';
import { MAIN_NAME_LIST, GUEST_COUNT_OPTIONS, MONTHS_HU, TOLERANCE } from '../../src/lib/config';

describe('getInitials', () => {
  it.each([
    ['Kovács Anna', 'KA'],
    ['szabó csilla', 'SC'],
    ['Boti', 'B'],
    ['Márki Gergely László', 'MG'], // max 2 betű
    ['  Dóri   Békási  ', 'DB'], // extra szóközök
    ['Ádám Őrs', 'ÁŐ'], // ékezetes nagybetű
    ['', ''],
  ])('"%s" → "%s"', (name, expected) => {
    expect(getInitials(name)).toBe(expected);
  });
});

describe('getAvatarColor', () => {
  it('determinisztikus: ugyanaz a név mindig ugyanazt a színt kapja', () => {
    expect(getAvatarColor('Csenge Domokos')).toEqual(getAvatarColor('Csenge Domokos'));
  });

  it('Tailwind bg/text osztálypárt ad', () => {
    const c = getAvatarColor('Gergely Márki');
    expect(c.bg).toMatch(/^bg-[a-z]+-100$/);
    expect(c.text).toMatch(/^text-[a-z]+-800$/);
  });

  it('több színt is kioszt a tagok között', () => {
    const colors = new Set(MAIN_NAME_LIST.map((n) => getAvatarColor(n).bg));
    expect(colors.size).toBeGreaterThan(3);
  });

  it('üres névre sem dob hibát', () => {
    expect(() => getAvatarColor('')).not.toThrow();
  });
});

describe('config', () => {
  it('a névlista magyar ábécé szerint rendezett', () => {
    const sorted = [...MAIN_NAME_LIST].sort((a, b) => a.localeCompare(b, 'hu'));
    expect(MAIN_NAME_LIST).toEqual(sorted);
  });

  it('a névlistában nincs duplikátum (kis/nagybetűtől függetlenül)', () => {
    const lower = MAIN_NAME_LIST.map((n) => n.toLowerCase().trim());
    expect(new Set(lower).size).toBe(lower.length);
  });

  it('a nevek nincsenek szóközzel körbevéve és nem üresek', () => {
    for (const n of MAIN_NAME_LIST) {
      expect(n).toBe(n.trim());
      expect(n.length).toBeGreaterThan(0);
    }
  });

  it('vendégszám opciók: "0"…"10"', () => {
    expect(GUEST_COUNT_OPTIONS).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
  });

  it('12 magyar hónapnév, januártól decemberig', () => {
    expect(MONTHS_HU).toHaveLength(12);
    expect(MONTHS_HU[0]).toBe('Január');
    expect(MONTHS_HU[11]).toBe('December');
  });

  it('befizetési tűréshatár pozitív', () => {
    expect(TOLERANCE).toBeGreaterThan(0);
  });
});
