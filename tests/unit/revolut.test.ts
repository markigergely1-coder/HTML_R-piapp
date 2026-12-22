import { describe, it, expect } from 'vitest';
import { parseRevolutCsv, matchPayments, type RevolutTransaction } from '../../src/lib/revolut';
import type { SettlementPersonRow } from '../../src/lib/firestore';

const HU_HEADER = 'Típus;Termék;Indítva;Elvégezve;Leírás;Összeg;Díj;Pénznem;Állapot;Egyenleg';
const huRow = (desc: string, amount: string, state = 'ELVÉGEZVE') =>
  `ÁTUTALÁS;Jelenlegi;2026-06-03 10:00;2026-06-03 10:01;${desc};${amount};0,00;HUF;${state};100000,00`;

const EN_HEADER = 'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance';
const enRow = (desc: string, amount: string, state = 'COMPLETED') =>
  `TRANSFER,Current,2026-06-03 10:00,2026-06-03 10:01,${desc},${amount},0.00,HUF,${state},100000.00`;

describe('parseRevolutCsv — magyar kivonat (pontosvessző)', () => {
  const csv = [
    HU_HEADER,
    huRow('Átutalás tőle: KISS JÁNOS', '4500,00'),
    huRow('Átutalás tőle: NAGY ÉVA', '6900,00'),
    huRow('Átutalás tőle: KISS JÁNOS', '2300,00'), // második utalás → összeadjuk
    huRow('Kártyás fizetés: Tesco', '-12000,00'), // kimenő → kihagyjuk
    huRow('Átutalás neki: Terembérlet Kft', '-103520,00'), // kimenő
    huRow('Átutalás tőle: FÜGGŐ PÉTER', '5000,00', 'FÜGGŐBEN'), // nem teljesült → kihagyjuk
  ].join('\n');

  const r = parseRevolutCsv(csv);

  it('nem ad hibát és felismeri az oszlopokat', () => {
    expect(r.error).toBeUndefined();
    expect(r.columns).toContain('Leírás');
    expect(r.columns).toContain('Összeg');
  });

  it('csak a bejövő, teljesült utalásokat veszi fel', () => {
    expect(r.transactions.map((t) => t.name).sort()).toEqual(['KISS JÁNOS', 'NAGY ÉVA']);
  });

  it('a tizedesvesszős összeget számmá alakítja', () => {
    expect(r.transactions.find((t) => t.name === 'NAGY ÉVA')!.amount).toBe(6900);
  });

  it('ugyanattól a küldőtől érkező utalásokat összeadja', () => {
    expect(r.transactions.find((t) => t.name === 'KISS JÁNOS')!.amount).toBe(6800);
  });

  it('megőrzi az eredeti leírást', () => {
    expect(r.transactions[0].rawDescription).toMatch(/^Átutalás tőle:/);
  });
});

describe('parseRevolutCsv — angol kivonat (vessző)', () => {
  it('"Transfer from" leírást és COMPLETED állapotot kezel', () => {
    const csv = [EN_HEADER, enRow('Transfer from John Smith', '4500.00'), enRow('To Landlord', '-500.00')].join('\n');
    const r = parseRevolutCsv(csv);
    expect(r.transactions).toEqual([{ name: 'John Smith', amount: 4500, rawDescription: 'Transfer from John Smith' }]);
  });

  it('idézőjeles mezőt vesszővel kezel', () => {
    const csv = [EN_HEADER, enRow('"Transfer from Smith, John"', '1200.00')].join('\n');
    const r = parseRevolutCsv(csv);
    expect(r.transactions[0].name).toBe('Smith, John');
  });

  it('kettőzött idézőjelet ("") escape-ként kezel', () => {
    const csv = [EN_HEADER, enRow('"Transfer from Anna ""Pötyi"" Kovács"', '1000.00')].join('\n');
    expect(parseRevolutCsv(csv).transactions[0].name).toBe('Anna "Pötyi" Kovács');
  });

  it('CRLF sorvégeket kezel', () => {
    const csv = [EN_HEADER, enRow('Transfer from Jane Doe', '2000.00')].join('\r\n') + '\r\n';
    expect(parseRevolutCsv(csv).transactions).toHaveLength(1);
  });

  it('a 0 összegű és nem szám összegű sorokat kihagyja', () => {
    const csv = [EN_HEADER, enRow('Transfer from A', '0'), enRow('Transfer from B', 'abc')].join('\n');
    expect(parseRevolutCsv(csv).transactions).toEqual([]);
  });
});

describe('parseRevolutCsv — hibás bemenet', () => {
  it('üres fájl', () => {
    expect(parseRevolutCsv('').error).toBe('A fájl üres.');
    expect(parseRevolutCsv('   \n  ').error).toBe('A fájl üres.');
  });

  it('hiányzó Leírás/Összeg oszlop → érthető hibaüzenet a talált oszlopokkal', () => {
    const r = parseRevolutCsv('Dátum;Név;Valami\n2026-01-01;X;Y');
    expect(r.error).toMatch(/Nem találom/);
    expect(r.error).toContain('Dátum');
    expect(r.transactions).toEqual([]);
  });

  it('állapot oszlop nélkül is működik', () => {
    const r = parseRevolutCsv('Description,Amount\nTransfer from Solo Player,3000');
    expect(r.transactions).toEqual([{ name: 'Solo Player', amount: 3000, rawDescription: 'Transfer from Solo Player' }]);
  });
});

describe('matchPayments', () => {
  const people: SettlementPersonRow[] = [
    { name: 'János Kiss', count: 2, amount: 4600 },
    { name: 'Éva Nagy', count: 2, amount: 4600 },
    { name: 'Gergely Márki', count: 4, amount: 9200 },
    { name: 'Boti', count: 1, amount: 2300 },
    { name: 'János Kiss - Vendég Pál', count: 1, amount: 2300 }, // vendég → a meghívó fizeti
  ];
  const tx = (name: string, amount: number): RevolutTransaction => ({ name, amount, rawDescription: `from ${name}` });

  it('manuális név-mapping alapján párosít', () => {
    const { results, matchedRevolutNames } = matchPayments(
      people, [tx('KISS J', 6900)], new Map([['KISS J', 'János Kiss']]), 500,
    );
    const r = results.find((x) => x.systemName === 'János Kiss')!;
    expect(r).toMatchObject({ paid: 6900, matchedRevolutName: 'KISS J', diff: 0, status: 'paid' });
    expect(matchedRevolutNames.has('KISS J')).toBe(true);
  });

  it('pontos névegyezés (kis/nagybetű független)', () => {
    const { results } = matchPayments(people, [tx('ÉVA NAGY', 4600)], new Map(), 500);
    expect(results.find((x) => x.systemName === 'Éva Nagy')!.status).toBe('paid');
  });

  it('fuzzy: fordított névsorrendet is párosít, ha egyértelmű', () => {
    const { results } = matchPayments(people, [tx('MARKI GERGELY', 9200)], new Map(), 500);
    expect(results.find((x) => x.systemName === 'Gergely Márki')!.matchedRevolutName).toBe('MARKI GERGELY');
  });

  it('fuzzy: kétértelmű egyezésnél NEM párosít', () => {
    const ppl: SettlementPersonRow[] = [{ name: 'Anna Kovács', count: 1, amount: 2300 }];
    const { results } = matchPayments(ppl, [tx('ANNA SZABÓ', 2300), tx('ANNA TÓTH', 2300)], new Map(), 500);
    expect(results[0].status).toBe('unpaid');
    expect(results[0].paid).toBeNull();
  });

  it('egy tranzakciót nem használ fel kétszer', () => {
    const ppl: SettlementPersonRow[] = [
      { name: 'Anna Kovács', count: 1, amount: 2300 },
      { name: 'Anna Szabó', count: 1, amount: 2300 },
    ];
    const { results } = matchPayments(ppl, [tx('ANNA KOVÁCS', 2300)], new Map(), 500);
    expect(results.find((r) => r.systemName === 'Anna Kovács')!.status).toBe('paid');
    expect(results.find((r) => r.systemName === 'Anna Szabó')!.status).toBe('unpaid');
  });

  it('a vendégsor ("X - Y") nem külön fizető, a díja a meghívóé', () => {
    const { results } = matchPayments(people, [], new Map(), 500);
    expect(results.map((r) => r.systemName)).not.toContain('János Kiss - Vendég Pál');
    expect(results).toHaveLength(4);
    expect(results.find((r) => r.systemName === 'János Kiss')!.expected).toBe(6900);
  });

  it('aki csak a saját részét fizeti ki, a vendégét nem → underpaid', () => {
    const { results } = matchPayments(people, [tx('JÁNOS KISS', 4600)], new Map(), 500);
    expect(results.find((r) => r.systemName === 'János Kiss')!.status).toBe('underpaid');
  });

  const markiak: SettlementPersonRow[] = [
    { name: 'Gergely Márki', count: 1, amount: 5000 },
    { name: 'László Márki', count: 1, amount: 5000 },
  ];
  const statuses = (r: ReturnType<typeof matchPayments>) => r.results.map((x) => x.status);

  it.each([
    ['mapping nélkül', new Map<string, string>()],
    ['mappinggel', new Map([['MÁRKI LÁSZLÓ', 'László Márki']])],
  ])('közös vezetéknév: csak az a fizetett, aki utalt (%s)', (_l, mapping) => {
    expect(statuses(matchPayments(markiak, [tx('MÁRKI LÁSZLÓ', 5000)], mapping, 500))).toEqual(['unpaid', 'paid']);
  });

  it('közös vezetéknév: harmadik családtag utalását nem osztja ki találgatással', () => {
    const r = matchPayments(markiak, [tx('MÁRKI LÁSZLÓ', 5000), tx('MÁRKI KATALIN', 5000)], new Map(), 500);
    expect(statuses(r)).toEqual(['unpaid', 'paid']);
    expect(r.matchedRevolutNames.has('MÁRKI KATALIN')).toBe(false);
  });

  it('plusz keresztnévvel is párosít', () => {
    expect(statuses(matchPayments(markiak, [tx('Márki Gergely Ádám', 5000)], new Map(), 500))).toEqual(['paid', 'unpaid']);
  });

  it.each([
    [6900, 'paid', 0],
    [7400, 'paid', 500], // pont a tűréshatáron
    [6400, 'paid', -500],
    [7401, 'overpaid', 501],
    [6399, 'underpaid', -501],
  ])('befizetve %i Ft (elvárt 6900) → %s', (paid, status, diff) => {
    const { results } = matchPayments(people, [tx('JÁNOS KISS', paid)], new Map(), 500);
    const r = results.find((x) => x.systemName === 'János Kiss')!;
    expect(r.status).toBe(status);
    expect(r.diff).toBe(diff);
  });

  it('befizetés nélkül: unpaid, diff null', () => {
    const { results } = matchPayments(people, [], new Map(), 500);
    expect(results.every((r) => r.status === 'unpaid' && r.diff === null)).toBe(true);
  });
});
