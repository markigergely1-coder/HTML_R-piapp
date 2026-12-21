// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getCurrentTheme, setTheme, toggleTheme, applyTheme, watchSystemTheme } from '../../src/lib/theme';

/** Beállítja, hogy a "rendszer" sötét módot kér-e, és visszaadja a change-listenert. */
function mockSystemDark(dark: boolean) {
  const listeners: (() => void)[] = [];
  const mq = {
    matches: dark,
    addEventListener: (_: string, cb: () => void) => listeners.push(cb),
  };
  window.matchMedia = vi.fn().mockReturnValue(mq) as unknown as typeof window.matchMedia;
  return { mq, fire: () => listeners.forEach((l) => l()) };
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  mockSystemDark(false);
});

describe('téma', () => {
  it('alapból a rendszer beállítását követi (világos)', () => {
    expect(getCurrentTheme()).toBe('light');
  });

  it('alapból a rendszer beállítását követi (sötét)', () => {
    mockSystemDark(true);
    expect(getCurrentTheme()).toBe('dark');
  });

  it('a felhasználó választása felülírja a rendszert és megmarad', () => {
    mockSystemDark(true);
    setTheme('light');
    expect(getCurrentTheme()).toBe('light');
    expect(localStorage.getItem('ropi-theme')).toBe('light');
  });

  it('setTheme a <html data-theme> attribútumot is beállítja', () => {
    setTheme('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('toggleTheme oda-vissza vált', () => {
    expect(toggleTheme()).toBe('dark');
    expect(toggleTheme()).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('érvénytelen tárolt értéket figyelmen kívül hagy', () => {
    localStorage.setItem('ropi-theme', 'lila');
    expect(getCurrentTheme()).toBe('light');
  });

  it('applyTheme a jelenlegi témát írja a DOM-ra', () => {
    mockSystemDark(true);
    applyTheme();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('rendszerváltáskor frissül, ha a felhasználó nem választott', () => {
    const sys = mockSystemDark(false);
    watchSystemTheme();
    sys.mq.matches = true;
    sys.fire();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('rendszerváltáskor NEM írja felül a felhasználó választását', () => {
    const sys = mockSystemDark(false);
    setTheme('light');
    watchSystemTheme();
    sys.mq.matches = true;
    sys.fire();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('matchMedia nélküli böngészőben is működik (világos)', () => {
    // @ts-expect-error — régi böngésző szimulálása
    window.matchMedia = undefined;
    expect(getCurrentTheme()).toBe('light');
    expect(() => watchSystemTheme()).not.toThrow();
  });
});
