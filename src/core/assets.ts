export type ZoneId = 1 | 2 | 3;

export type AssetLoadState = 'idle' | 'loading' | 'ready' | 'fallback';

/**
 * Deduplicating progressive zone asset queue with clean fallback transitions
 * when network or asset decoding fails.
 */
export class ZoneAssetQueue {
  private readonly fetcher: (zone: ZoneId) => Promise<void>;
  private readonly states = new Map<ZoneId, AssetLoadState>();
  private readonly inFlight = new Map<ZoneId, Promise<AssetLoadState>>();

  constructor(fetcher: (zone: ZoneId) => Promise<void>) {
    this.fetcher = fetcher;
  }

  prefetch(zone: ZoneId): Promise<AssetLoadState> {
    return this.loadOrJoin(zone);
  }

  ensureReady(zone: ZoneId): Promise<AssetLoadState> {
    return this.loadOrJoin(zone);
  }

  getState(zone: ZoneId): AssetLoadState {
    return this.states.get(zone) ?? 'idle';
  }

  private loadOrJoin(zone: ZoneId): Promise<AssetLoadState> {
    const existing = this.inFlight.get(zone);
    if (existing) {
      return existing;
    }

    const currentState = this.getState(zone);
    if (currentState === 'ready' || currentState === 'fallback') {
      return Promise.resolve(currentState);
    }

    this.states.set(zone, 'loading');

    let fetchPromise: Promise<void>;
    try {
      fetchPromise = this.fetcher(zone);
    } catch {
      this.states.set(zone, 'fallback');
      return Promise.resolve('fallback');
    }

    const settledPromise = fetchPromise.then(
      (): AssetLoadState => {
        this.states.set(zone, 'ready');
        this.inFlight.delete(zone);
        return 'ready';
      },
      (): AssetLoadState => {
        this.states.set(zone, 'fallback');
        this.inFlight.delete(zone);
        return 'fallback';
      },
    );

    this.inFlight.set(zone, settledPromise);
    return settledPromise;
  }
}
