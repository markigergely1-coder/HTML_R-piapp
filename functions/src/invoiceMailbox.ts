/**
 * Postafiók-műveletek a számlaszinkronhoz (hamis klienssel tesztelhető).
 *
 * FONTOS: az imapflow `fetch()` ciklusán belül nem futtatható másik IMAP
 * parancs, mert holtpontra jut. Ezért előbb végigolvassuk a fejléceket, és csak
 * utána töltünk le leveleket.
 */
import type { FetchMessageObject, ImapFlow } from 'imapflow';

type MailClient = Pick<ImapFlow, 'fetch' | 'fetchOne'>;

export async function listInvoiceHeaders(
  client: MailClient,
  criteria: { from: string; subject: string },
): Promise<FetchMessageObject[]> {
  const headers: FetchMessageObject[] = [];
  for await (const msg of client.fetch(criteria, { envelope: true, uid: true })) {
    headers.push(msg);
  }
  return headers;
}

/** Teljes levél UID alapján (a `uid: true` opció nélkül sorszámként értelmezné). */
export async function downloadMessageSource(client: MailClient, uid: number): Promise<Buffer | null> {
  const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
  return msg && msg.source ? msg.source : null;
}
