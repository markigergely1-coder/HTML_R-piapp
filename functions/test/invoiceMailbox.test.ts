import { describe, it, expect } from 'vitest';
import { downloadMessageSource, listInvoiceHeaders } from '../src/invoiceMailbox';

/** Az imapflow-hoz hasonlóan nem enged parancsot, amíg egy fetch() ciklus nyitva van. */
function fakeClient() {
  let fetching = false;
  const calls: unknown[][] = [];
  const client = {
    async *fetch() {
      fetching = true;
      try {
        yield { seq: 1, uid: 901 };
        yield { seq: 2, uid: 902 };
      } finally {
        fetching = false;
      }
    },
    async fetchOne(...args: unknown[]) {
      if (fetching) throw new Error('holtpont: parancs a fetch cikluson belül');
      calls.push(args);
      return args[0] === '999' ? false : { seq: 1, uid: Number(args[0]), source: Buffer.from(`mail-${args[0]}`) };
    },
  };
  return { client: client as unknown as Parameters<typeof listInvoiceHeaders>[0], calls };
}

describe('invoiceMailbox', () => {
  it('a fejlécek listázása után a levelek letölthetők, UID alapján', async () => {
    const { client, calls } = fakeClient();
    const sources: string[] = [];
    for (const h of await listInvoiceHeaders(client, { from: 'a@b.hu', subject: 'Számla' })) {
      sources.push(String(await downloadMessageSource(client, h.uid)));
    }
    expect(sources).toEqual(['mail-901', 'mail-902']);
    expect(calls[0]).toEqual(['901', { source: true }, { uid: true }]);
  });

  it('hiányzó levélnél null', async () => {
    expect(await downloadMessageSource(fakeClient().client, 999)).toBeNull();
  });
});
