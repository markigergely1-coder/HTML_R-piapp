/**
 * Számla-feldolgozás tiszta logikája (Gmail / Firestore nélkül tesztelhető).
 */

/**
 * Kiolvassa a fizetendő végösszeget a számla PDF szövegéből.
 * 1) Elsődleges: "Végösszeg / Fizetendő / Összesen: 103.520 Ft"
 * 2) Tartalék: a szövegben szereplő UTOLSÓ "... Ft / HUF" összeg
 * Visszatér null-lal, ha semmi nem található.
 */
export function extractInvoiceAmount(text: string): number | null {
  const regex = /(Végösszeg|Fizetendő|Összesen)\s*:?\s*([\d\s\.]+)\s*(Ft|HUF)/i;
  const match = regex.exec(text);

  let amount: number | null = null;
  if (match) {
    const amountStr = match[2].replace(/[\s\xa0\.]/g, '');
    amount = parseInt(amountStr, 10);
  } else {
    const altRegex = /(?<!\d)([\d\s\.]+)\s*(Ft|HUF)/ig;
    let altMatch;
    let lastAltMatch = null;
    while ((altMatch = altRegex.exec(text)) !== null) {
      lastAltMatch = altMatch;
    }
    if (lastAltMatch) {
      const amountStr = lastAltMatch[1].replace(/[\s\xa0\.]/g, '');
      amount = parseInt(amountStr, 10);
    }
  }
  return amount && Number.isFinite(amount) ? amount : null;
}

/**
 * Az email fejléc dátumát Date-té alakítja. imapflow 2 óta ez lehet Date vagy
 * string; értelmezhetetlen / hiányzó dátumnál a `fallback`-et adja vissza.
 */
export function normalizeEmailDate(raw: Date | string | undefined | null, fallback: Date = new Date()): Date {
  const parsed = raw ? new Date(raw) : null;
  return parsed && !isNaN(parsed.getTime()) ? parsed : fallback;
}

/**
 * A számla a levél ELŐZŐ hónapjára vonatkozik (pl. júniusi levél → május).
 * Január → előző év december. A hónap 1-12 közötti.
 */
export function invoiceTargetMonth(emailDate: Date): { year: number; month: number; key: string } {
  let month = emailDate.getMonth(); // 0-indexed = az előző hónap 1-indexed száma
  let year = emailDate.getFullYear();
  if (month === 0) {
    month = 12;
    year -= 1;
  }
  return { year, month, key: `${year}-${month}` };
}
