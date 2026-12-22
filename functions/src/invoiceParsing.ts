/**
 * Számla-feldolgozás tiszta logikája (Gmail / Firestore nélkül tesztelhető).
 */

/**
 * Összeg: számjegyek szóköz / pont / vessző tagolással, opcionális ",-" véggel.
 * Vessző csak közvetlenül számjegy előtt lehet (a felsorolás vesszője nem az).
 */
const AMOUNT = String.raw`(\d(?:[\d\s.]|,(?=\d))*)(?:[,.]?-+)?\s*(?:Ft|HUF)`;

/** "103.520,00" / "103 520" / "103,520" / "103520.00" → egész Ft */
function parseHuf(raw: string): number {
  const compact = raw.replace(/\s/g, '');
  // A végén álló 1-2 jegy tizedes (fillér), a 3 jegyű csoport ezres tagolás
  const m = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(compact)!;
  const whole = m[1]!.replace(/[.,]/g, '');
  return Math.round(Number(`${whole}.${m[2] ?? '0'}`));
}

/**
 * Kiolvassa a fizetendő végösszeget a számla PDF szövegéből.
 * 1) Elsődleges: "Végösszeg / Fizetendő / Összesen: 103.520 Ft"
 * 2) Tartalék: a szövegben szereplő UTOLSÓ "... Ft / HUF" összeg
 * Visszatér null-lal, ha semmi nem található.
 */
export function extractInvoiceAmount(text: string): number | null {
  const labelled = new RegExp(String.raw`(?:Végösszeg|Fizetendő|Összesen)\s*:?\s*${AMOUNT}`, 'i').exec(text);
  const raw = labelled
    ? labelled[1]
    : [...text.matchAll(new RegExp(String.raw`(?<!\d)${AMOUNT}`, 'gi'))].at(-1)?.[1];
  if (!raw) return null;
  const amount = parseHuf(raw);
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
