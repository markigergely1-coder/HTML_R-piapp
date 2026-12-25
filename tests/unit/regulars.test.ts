import { describe, it, expect } from 'vitest';
import { regularPlayers } from '../../src/lib/regulars';

const NAMES = ['Áron', 'Boti', 'Csanád', 'Detti'];
const byDate = (...sessions: string[][]) => new Map(sessions.map((s, i) => [`2026-12-${String(i + 1).padStart(2, '0')}`, s]));

describe('regularPlayers', () => {
  it('a leggyakoribb játékos van elöl', () => {
    const data = byDate(['Boti', 'Áron'], ['Boti', 'Áron'], ['Boti', 'Áron'], ['Boti']);
    expect(regularPlayers(data, NAMES)).toEqual(['Boti', 'Áron']);
  });

  it('azonos részvételnél magyar névsor dönt', () => {
    const s = ['Csanád', 'Áron', 'Boti'];
    expect(regularPlayers(byDate(s, s, s), NAMES)).toEqual(['Áron', 'Boti', 'Csanád']);
  });

  it('aki ritkábban jön a minimumnál, kimarad', () => {
    expect(regularPlayers(byDate(['Detti'], ['Detti']), NAMES)).toEqual([]);
    expect(regularPlayers(byDate(['Detti'], ['Detti']), NAMES, 2)).toEqual(['Detti']);
  });

  it('a vendégek és a nem listázott nevek nem számítanak', () => {
    const s = ['Boti - Vendég Vili', 'Régi Tag'];
    expect(regularPlayers(byDate(s, s, s), NAMES)).toEqual([]);
  });

  it('egy alkalmon belüli duplikált rekord egynek számít, a kis-nagybetű mindegy', () => {
    expect(regularPlayers(byDate(['Boti', 'boti '], ['BOTI']), NAMES, 2)).toEqual(['Boti']);
    expect(regularPlayers(byDate(['Boti', 'boti ', 'BOTI']), NAMES, 2)).toEqual([]);
  });

  it('üres adatnál üres lista, a bemenet sorrendje nem változik', () => {
    const names = ['Detti', 'Áron'];
    expect(regularPlayers(new Map(), names)).toEqual([]);
    regularPlayers(byDate(['Áron', 'Detti']), names, 1);
    expect(names).toEqual(['Detti', 'Áron']);
  });
});
