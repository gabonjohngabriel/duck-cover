import { describe, expect, it, vi } from 'vitest';
import { ZoneAssetQueue, type ZoneId } from '../../src/core/assets';

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('ZoneAssetQueue', () => {
  it('starts zones in idle state', () => {
    const fetcher = vi.fn(async (_zone: ZoneId) => {});
    const queue = new ZoneAssetQueue(fetcher);

    expect(queue.getState(1)).toBe('idle');
    expect(queue.getState(2)).toBe('idle');
    expect(queue.getState(3)).toBe('idle');
  });

  it('deduplicates concurrent prefetch calls so fetcher runs once', async () => {
    const deferred = createDeferred();
    const fetcher = vi.fn(() => deferred.promise);
    const queue = new ZoneAssetQueue(fetcher);

    const p1 = queue.prefetch(2);
    const p2 = queue.prefetch(2);

    expect(queue.getState(2)).toBe('loading');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(2);

    deferred.resolve();
    const [s1, s2] = await Promise.all([p1, p2]);

    expect(s1).toBe('ready');
    expect(s2).toBe('ready');
    expect(queue.getState(2)).toBe('ready');

    // Subsequent prefetch or ensureReady reuses ready state without re-fetching
    expect(await queue.prefetch(2)).toBe('ready');
    expect(await queue.ensureReady(2)).toBe('ready');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('ensureReady awaits an in-flight slow prefetch instead of rejecting or returning early', async () => {
    const deferred = createDeferred();
    const fetcher = vi.fn(() => deferred.promise);
    const queue = new ZoneAssetQueue(fetcher);

    const prefetchPromise = queue.prefetch(2);
    let settled = false;
    const readyPromise = queue.ensureReady(2).then((state) => {
      settled = true;
      return state;
    });

    await Promise.resolve();
    expect(settled).toBe(false);
    expect(queue.getState(2)).toBe('loading');

    deferred.resolve();
    const [prefetchState, readyState] = await Promise.all([
      prefetchPromise,
      readyPromise,
    ]);

    expect(settled).toBe(true);
    expect(prefetchState).toBe('ready');
    expect(readyState).toBe('ready');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('transitions cleanly to fallback when fetcher rejects without unhandled rejection', async () => {
    const deferred = createDeferred();
    const fetcher = vi.fn(() => deferred.promise);
    const queue = new ZoneAssetQueue(fetcher);

    const prefetchPromise = queue.prefetch(2);
    const readyPromise = queue.ensureReady(2);

    deferred.reject(new Error('network error'));

    const [prefetchState, readyState] = await Promise.all([
      prefetchPromise,
      readyPromise,
    ]);

    expect(prefetchState).toBe('fallback');
    expect(readyState).toBe('fallback');
    expect(queue.getState(2)).toBe('fallback');
    expect(await queue.ensureReady(2)).toBe('fallback');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('tracks zone states independently across zones 1, 2, and 3', async () => {
    const fetcher = vi.fn(async (zone: ZoneId) => {
      if (zone === 2) {
        throw new Error('zone 2 failed');
      }
    });
    const queue = new ZoneAssetQueue(fetcher);

    const [z1, z2, z3] = await Promise.all([
      queue.ensureReady(1),
      queue.prefetch(2),
      queue.ensureReady(3),
    ]);

    expect(z1).toBe('ready');
    expect(z2).toBe('fallback');
    expect(z3).toBe('ready');
    expect(queue.getState(1)).toBe('ready');
    expect(queue.getState(2)).toBe('fallback');
    expect(queue.getState(3)).toBe('ready');
  });
});
