import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { generateSettlementExcel } from '../../src/lib/excel';
import { generateSettlementPdf } from '../../src/lib/pdf';
import type { SettlementPersonRow, SettlementBreakdownRow } from '../../src/lib/firestore';

const perPerson: SettlementPersonRow[] = [
  { name: 'Csenge Domokos', count: 3, amount: 7520.4 },
  { name: 'Gergely Márki', count: 4, amount: 10_026.6 },
  { name: 'Dóri Kőrösi', count: 1, amount: 2506.5 },
];
const breakdown: SettlementBreakdownRow[] = [
  { date: '2026-05-05', costPerSession: 25_880, attendeeCount: 8, costPerPerson: 3235 },
  { date: '2026-05-12', costPerSession: 25_880, attendeeCount: 10, costPerPerson: 2588 },
];

async function readWorkbook(blob: Blob) {
  return XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: 'array' });
}
const rows = (ws: XLSX.WorkSheet) => XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: true });

describe('generateSettlementExcel', () => {
  it('érvényes .xlsx fájlt ad (ZIP "PK" fejléc, helyes MIME típus)', async () => {
    const blob = await generateSettlementExcel({ year: 2026, monthName: 'Május', perPerson });
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const head = new Uint8Array(await blob.arrayBuffer()).slice(0, 2);
    expect(String.fromCharCode(...head)).toBe('PK');
  });

  it('Összesítő lap: cím, fejléc, személyek kerekítve és összesen sor', async () => {
    const wb = await readWorkbook(await generateSettlementExcel({ year: 2026, monthName: 'Május', perPerson }));
    expect(wb.SheetNames).toEqual(['Összesítő']); // bontás nélkül csak egy lap
    const r = rows(wb.Sheets['Összesítő']);
    expect(r[0]).toEqual(['Havi Röplabda Elszámolás — 2026. Május']);
    expect(r[2]).toEqual(['Név', 'Részvétel', 'Fizetendő (Ft)']);
    expect(r[3]).toEqual(['Csenge Domokos', 3, 7520]);
    expect(r[4]).toEqual(['Gergely Márki', 4, 10_027]);
    expect(r[5]).toEqual(['Dóri Kőrösi', 1, 2507]); // ékezet (ő) megmarad
    expect(r[6]).toEqual(['Összesen', 8, 20_054]);
  });

  it('Bontás lap, ha van alkalmankénti bontás', async () => {
    const wb = await readWorkbook(await generateSettlementExcel({ year: 2026, monthName: 'Május', perPerson, breakdown }));
    expect(wb.SheetNames).toEqual(['Összesítő', 'Bontás']);
    const r = rows(wb.Sheets['Bontás']);
    expect(r[2]).toEqual(['Dátum', 'Költség / alkalom (Ft)', 'Létszám', 'Költség / fő (Ft)']);
    expect(r[3]).toEqual(['2026-05-05', 25_880, 8, 3235]);
    expect(r[4]).toEqual(['2026-05-12', 25_880, 10, 2588]);
  });

  it('+1% banki díj jelölése a címben és a fejlécekben', async () => {
    const wb = await readWorkbook(
      await generateSettlementExcel({ year: 2026, monthName: 'Május', perPerson, breakdown, bankFeeApplied: true }),
    );
    const s = rows(wb.Sheets['Összesítő']);
    expect(String(s[0][0])).toContain('+1% banki költség');
    expect(s[2][2]).toBe('Fizetendő (+1% banki díjjal, Ft)');
    expect(rows(wb.Sheets['Bontás'])[2][3]).toBe('Költség / fő (+1% díjjal, Ft)');
  });

  it('üres listánál is működik (csak összesen sor)', async () => {
    const wb = await readWorkbook(await generateSettlementExcel({ year: 2026, monthName: 'Május', perPerson: [] }));
    expect(rows(wb.Sheets['Összesítő'])[3]).toEqual(['Összesen', 0, 0]);
  });
});

describe('generateSettlementPdf', () => {
  async function pdfText(opts: Parameters<typeof generateSettlementPdf>[0]) {
    const blob = await generateSettlementPdf(opts);
    return { blob, text: Buffer.from(await blob.arrayBuffer()).toString('latin1') };
  }

  it('érvényes, egyoldalas PDF-et ad', async () => {
    const { blob, text } = await pdfText({ year: 2026, monthName: 'Május', perPerson });
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(blob.size).toBeGreaterThan(1000);
    expect(text.match(/\/Type \/Page\b/g)).toHaveLength(1);
  });

  it('tartalmazza a címet, a neveket és az összesent', async () => {
    const { text } = await pdfText({ year: 2026, monthName: 'Május', perPerson });
    expect(text).toContain('2026. Május');
    expect(text).toContain('Csenge Domokos');
    expect(text).toContain('Gergely Márki');
    expect(text).toContain('Összesen');
  });

  it('a Helvetica által nem támogatott ő/ű betűket ö/ü-re cseréli', async () => {
    const { text } = await pdfText({ year: 2026, monthName: 'Május', perPerson });
    expect(text).toContain('Dóri Körösi');
    expect(text).not.toContain('Kőrösi');
  });

  it('+1% banki díj jelölése', async () => {
    const { text } = await pdfText({ year: 2026, monthName: 'Május', perPerson, bankFeeApplied: true });
    expect(text).toContain('Fizetendö \\(+1%\\)'); // "ő" → "ö"; a PDF a zárójelet \\( -ként írja
  });

  it('sok taggal több oldalra tördel', async () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ name: `Játékos ${i + 1}`, count: 1, amount: 1000 }));
    const { text } = await pdfText({ year: 2026, monthName: 'Május', perPerson: many });
    expect((text.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(1);
  });
});
