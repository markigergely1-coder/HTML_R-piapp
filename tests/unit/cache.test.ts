import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cached, invalidate, invalidateAll, TTL } from '../../src/lib/cache';

beforeEach(() => {
  invalidateAll();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-05-12T10:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('cached', () => {
  it('első híváskor lefuttatja a lekérést és visszaadja az eredményt', async () => {
    const fetcher = vi.fn().mockResolvedValue(['Anna']);
    await expect(cached('members', TTL.MEDIUM, fetcher)).resolves.toEqual(['Anna']);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('TTL-en belül a cache-ből szolgál ki (nem kérdez le újra)', async () => {
    const fetcher = vi.fn().mockResolvedValue(1);
    await cached('k', TTL.SHORT, fetcher);
    vi.advanceTimersByTime(TTL.SHORT - 1);
    await cached('k', TTL.SHORT, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('TTL lejárta után újra lekérdez', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce('régi').mockResolvedValueOnce('új');
    await cached('k', TTL.SHORT, fetcher);
    vi.advanceTimersByTime(TTL.SHORT + 1);
    await expect(cached('k', TTL.SHORT, fetcher)).resolves.toBe('új');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('a különböző kulcsok függetlenek', async () => {
    const a = vi.fn().mockResolvedValue('A');
    const b = vi.fn().mockResolvedValue('B');
    await expect(cached('a', TTL.LONG, a)).resolves.toBe('A');
    await expect(cached('b', TTL.LONG, b)).resolves.toBe('B');
  });

  it('hibás lekérést NEM cache-el', async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('ok');
    await expect(cached('k', TTL.LONG, fetcher)).rejects.toThrow('offline');
    await expect(cached('k', TTL.LONG, fetcher)).resolves.toBe('ok');
  });
});

describe('invalidate', () => {
  it('pontos kulcsra törli', async () => {
    const fetcher = vi.fn().mockResolvedValue(1);
    await cached('attendance', TTL.LONG, fetcher);
    invalidate('attendance');
    await cached('attendance', TTL.LONG, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('prefixre ("kulcs:") is törli az összes al-kulcsot', async () => {
    const fetcher = vi.fn().mockResolvedValue(1);
    await cached('memberByEmail:a@x.hu', TTL.LONG, fetcher);
    await cached('memberByEmail:b@x.hu', TTL.LONG, fetcher);
    invalidate('memberByEmail');
    await cached('memberByEmail:a@x.hu', TTL.LONG, fetcher);
    await cached('memberByEmail:b@x.hu', TTL.LONG, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it('nem törli a csak hasonló nevű kulcsokat ("member" ≠ "members")', async () => {
    const fetcher = vi.fn().mockResolvedValue(1);
    await cached('members', TTL.LONG, fetcher);
    invalidate('member');
    await cached('members', TTL.LONG, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('invalidateAll mindent töröl', async () => {
    const fetcher = vi.fn().mockResolvedValue(1);
    await cached('a', TTL.LONG, fetcher);
    await cached('b', TTL.LONG, fetcher);
    invalidateAll();
    await cached('a', TTL.LONG, fetcher);
    await cached('b', TTL.LONG, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
});

describe('TTL konstansok', () => {
  it('SHORT < MEDIUM < LONG', () => {
    expect(TTL.SHORT).toBeLessThan(TTL.MEDIUM);
    expect(TTL.MEDIUM).toBeLessThan(TTL.LONG);
  });
});
