import { describe, it, expect, afterEach, vi } from 'vitest';
import { detectInAppBrowser } from '../../src/lib/inappBrowser';

function withUA(ua: string) {
  vi.stubGlobal('navigator', { userAgent: ua });
  return detectInAppBrowser();
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const DESKTOP_CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

describe('detectInAppBrowser — normál böngészők', () => {
  it.each([
    ['iPhone Safari', IPHONE_SAFARI, true, false],
    ['Android Chrome', ANDROID_CHROME, false, true],
    ['asztali Chrome', DESKTOP_CHROME, false, false],
  ])('%s: nem in-app', (_label, ua, isIOS, isAndroid) => {
    expect(withUA(ua)).toEqual({ isInApp: false, source: null, isIOS, isAndroid });
  });

  it('iOS Chrome (CriOS) nem in-app', () => {
    const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148';
    expect(withUA(ua).isInApp).toBe(false);
  });
});

describe('detectInAppBrowser — beépített app-böngészők', () => {
  it.each([
    ['Facebook', IPHONE_SAFARI.replace('Safari/604.1', '[FBAN/FBIOS;FBAV/480.0]')],
    ['Messenger', ANDROID_CHROME + ' Messenger/450'],
    ['Instagram', IPHONE_SAFARI + ' Instagram 350.0'],
    ['TikTok', ANDROID_CHROME + ' musical_ly_2024'],
    ['LinkedIn', IPHONE_SAFARI + ' LinkedInApp'],
    ['WeChat', ANDROID_CHROME + ' MicroMessenger/8.0'],
    ['Snapchat', IPHONE_SAFARI + ' Snapchat/13.0'],
  ])('%s felismerése', (source, ua) => {
    const r = withUA(ua);
    expect(r.isInApp).toBe(true);
    expect(r.source).toBe(source);
  });

  it('általános iOS WebView (nincs "Safari" az UA-ban)', () => {
    const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
    expect(withUA(ua)).toMatchObject({ isInApp: true, source: 'in-app WebView', isIOS: true });
  });

  it('Android WebView ("wv" jelölő)', () => {
    const ua = 'Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36';
    expect(withUA(ua)).toMatchObject({ isInApp: true, source: 'in-app WebView', isAndroid: true });
  });

  it('üres UA-ra nem dob hibát', () => {
    expect(withUA('').isInApp).toBe(false);
  });
});
