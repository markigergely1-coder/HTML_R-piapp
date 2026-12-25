import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createDeleteQueue } from '../../src/lib/pendingDelete';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function setup() {
  const onChange = vi.fn();
  const onError = vi.fn();
  const queue = createDeleteQueue(7000, onChange, onError);
  const item = (message = 'törölve', commit = vi.fn(async () => {})) => ({ message, commit, restore: vi.fn() });
  return { queue, onChange, onError, item };
}

describe('visszavonható törlés', () => {
  it('csak a várakozási idő után töröl, és pontosan egyszer', async () => {
    const { queue, onChange, item } = setup();
    const a = item();
    queue.schedule(a);
    expect(onChange).toHaveBeenLastCalledWith(a);
    await vi.advanceTimersByTimeAsync(6999);
    expect(a.commit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(a.commit).toHaveBeenCalledTimes(1);
    expect(a.restore).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('visszavonás után soha nem töröl', async () => {
    const { queue, onChange, item } = setup();
    const a = item();
    queue.schedule(a);
    queue.undo();
    await vi.advanceTimersByTimeAsync(20_000);
    await queue.flush();
    expect(a.commit).not.toHaveBeenCalled();
    expect(a.restore).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('a flush azonnal töröl, utána már nem vonható vissza', async () => {
    const { queue, item } = setup();
    const a = item();
    queue.schedule(a);
    await queue.flush();
    queue.undo();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(a.commit).toHaveBeenCalledTimes(1);
    expect(a.restore).not.toHaveBeenCalled();
  });

  it('új törlés az előzőt véglegesíti, a visszavonás csak az utolsóra hat', async () => {
    const { queue, onChange, item } = setup();
    const a = item('a');
    const b = item('b');
    queue.schedule(a);
    queue.schedule(b);
    expect(a.commit).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(b);
    queue.undo();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(b.commit).not.toHaveBeenCalled();
    expect(a.restore).not.toHaveBeenCalled();
  });

  it('sikertelen törlésnél a rekord visszakerül, és hibát jelez', async () => {
    const { queue, onError, item } = setup();
    const err = new Error('permission-denied');
    const a = item('a', vi.fn(async () => { throw err; }));
    queue.schedule(a);
    await vi.advanceTimersByTimeAsync(7000);
    expect(a.restore).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(err);
  });

  it('függő törlés nélkül a flush és az undo nem csinál semmit', async () => {
    const { queue, onChange } = setup();
    await queue.flush();
    queue.undo();
    expect(onChange).not.toHaveBeenCalled();
  });
});
