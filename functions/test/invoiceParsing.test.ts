import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PDFParse } from 'pdf-parse';
import { extractInvoiceAmount, normalizeEmailDate, invoiceTargetMonth } from '../src/invoiceParsing';

describe('extractInvoiceAmount', () => {
  it.each([
    ['Végösszeg: 103.520 Ft', 103_520],
    ['Végösszeg:103.520Ft', 103_520],
    ['Fizetendő: 96 000 HUF', 96_000],
    ['Összesen 85 200 Ft', 85_200],
    ['VÉGÖSSZEG: 1.234.567 Ft', 1_234_567], // kis/nagybetű független
    ['Végösszeg: 103\u00a0520 Ft', 103_520], // nem-törő szóköz
    ['Végösszeg: 103.520,00 Ft', 103_520],
    ['Fizetendő: 103 520,- Ft', 103_520],
    ['Összesen: 103,520 HUF', 103_520],
    ['Végösszeg: 103520.00 Ft', 103_520],
    ['Végösszeg: 103.520,50 Ft', 103_521],
  ])('elsődleges minta: "%s" → %i', (text, expected) => {
    expect(extractInvoiceAmount(text)).toBe(expected);
  });

  it('a "Végösszeg" sort előnyben részesíti a többi összeggel szemben', () => {
    const text = 'Nettó: 81.512 Ft\nÁFA: 22.008 Ft\nVégösszeg: 103.520 Ft\nBefizetve: 0 Ft';
    expect(extractInvoiceAmount(text)).toBe(103_520);
  });

  it('tartalék: kulcsszó nélkül az UTOLSÓ Ft összeget veszi', () => {
    const text = 'Terembérlet 6 alkalom\nEgységár: 17.253 Ft\nBruttó 103.520 Ft';
    expect(extractInvoiceAmount(text)).toBe(103_520);
  });

  it('tartalék: tizedes összeg, és a felsorolás vesszője nem olvad bele', () => {
    expect(extractInvoiceAmount('Bruttó 103.520,00 HUF')).toBe(103_520);
    expect(extractInvoiceAmount('2026.11.30, 103.520 Ft')).toBe(103_520);
  });

  it('null, ha nincs összeg a szövegben', () => {
    expect(extractInvoiceAmount('Ez egy levél számla nélkül.')).toBeNull();
    expect(extractInvoiceAmount('')).toBeNull();
  });

  it('null, ha az összeg 0', () => {
    expect(extractInvoiceAmount('Végösszeg: 0 Ft')).toBeNull();
  });
});

describe('normalizeEmailDate', () => {
  const fallback = new Date('2026-01-01T00:00:00Z');

  it('Date objektumot változatlanul ad vissza', () => {
    const d = new Date('2026-06-14T08:00:00Z');
    expect(normalizeEmailDate(d, fallback).toISOString()).toBe(d.toISOString());
  });

  it('értelmezhető stringet Date-té alakít (imapflow 2)', () => {
    expect(normalizeEmailDate('Sun, 14 Jun 2026 10:00:00 +0200', fallback).toISOString()).toBe('2026-06-14T08:00:00.000Z');
  });

  it.each([undefined, null, '', 'nem dátum'])('értelmezhetetlen (%s) → tartalék dátum', (raw) => {
    expect(normalizeEmailDate(raw as string | undefined, fallback)).toBe(fallback);
  });
});

describe('invoiceTargetMonth', () => {
  it('júniusi levél → májusi számla', () => {
    expect(invoiceTargetMonth(new Date(2026, 5, 14))).toEqual({ year: 2026, month: 5, key: '2026-5' });
  });

  it('januári levél → előző év decembere', () => {
    expect(invoiceTargetMonth(new Date(2026, 0, 3))).toEqual({ year: 2025, month: 12, key: '2025-12' });
  });

  it('decemberi levél → november', () => {
    expect(invoiceTargetMonth(new Date(2026, 11, 2))).toEqual({ year: 2026, month: 11, key: '2026-11' });
  });

  it('minden hónapra 1–12 közötti cél-hónapot ad', () => {
    for (let m = 0; m < 12; m++) {
      const { month } = invoiceTargetMonth(new Date(2026, m, 15));
      expect(month).toBeGreaterThanOrEqual(1);
      expect(month).toBeLessThanOrEqual(12);
    }
  });
});

describe('valódi számla PDF (Terembérlet.pdf) végig a teljes láncon', () => {
  const pdfPath = resolve(__dirname, '../../Terembérlet.pdf');

  it.skipIf(!existsSync(pdfPath))('pdf-parse v2 kiolvassa a 103 520 Ft végösszeget', async () => {
    const parser = new PDFParse({ data: readFileSync(pdfPath) });
    let text: string;
    try {
      text = (await parser.getText()).text;
    } finally {
      await parser.destroy();
    }
    expect(text).toContain('Végösszeg');
    expect(extractInvoiceAmount(text)).toBe(103_520);
  });
});
