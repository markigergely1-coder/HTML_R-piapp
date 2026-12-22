/**
 * A push feliratkozás kliens kódja (src/lib/notifications.ts) valódi security
 * rules mellett, sima tagként. Az FCM és a service worker helyettesítve van.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, type Firestore } from 'firebase/firestore';
import { createEnv, dbFor, seed, USERS } from './helpers';

vi.mock('../../src/lib/firebase', () => ({
  get db() {
    return (globalThis as { __TEST_DB__?: Firestore }).__TEST_DB__;
  },
  app: {},
  auth: { currentUser: null },
  messaging: {},
  VAPID_KEY: 'teszt',
}));
vi.mock('firebase/messaging', () => ({
  getToken: async () => 'token-1',
  deleteToken: async () => true,
  onMessage: () => () => {},
}));

import * as push from '../../src/lib/notifications';

const EMAIL = USERS.member.email;
let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await createEnv();
  const notification = { permission: 'granted', requestPermission: async () => 'granted' };
  vi.stubGlobal('window', { Notification: notification });
  vi.stubGlobal('Notification', notification);
  vi.stubGlobal('navigator', { userAgent: 'iPhone Safari/1', serviceWorker: { getRegistration: async () => ({}) } });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await env?.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
  (globalThis as { __TEST_DB__?: Firestore }).__TEST_DB__ = dbFor(env, 'member');
  await seed(env, (db) =>
    setDoc(doc(db, 'push_subscriptions/masik'), { memberId: 'm-other', memberEmail: USERS.other.email, token: 't2', enabled: true }));
});

describe('push feliratkozás sima tagként', () => {
  it('feliratkozik (nagybetűs emaillel is), újra feliratkozva nem duplikál, majd leiratkozik', async () => {
    expect(await push.subscribeToPush('m', EMAIL.toUpperCase())).toEqual({ ok: true, token: 'token-1' });
    await push.subscribeToPush('m', EMAIL);
    expect(await push.getMySubscriptions('m', EMAIL)).toMatchObject([{ token: 'token-1', memberEmail: EMAIL, enabled: true }]);

    await push.unsubscribeFromPush('m', EMAIL);
    expect(await push.getMySubscriptions('m', EMAIL)).toEqual([]);
  });

  it('token frissítés: hiányzó feliratkozást pótol, meglévőt békén hagy', async () => {
    expect((await push.refreshPushToken('m', EMAIL)).action).toBe('resubscribed');
    expect((await push.refreshPushToken('m', EMAIL)).action).toBe('none');
  });
});
