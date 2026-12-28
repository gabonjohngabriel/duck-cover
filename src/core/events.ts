export type GameEventMap = {
  'ability:triggered': { id: 'dash' | 'shield' | 'shockwave' };
  'ability:ready': { id: 'dash' | 'shield' | 'shockwave' };
  'player:jump': { coyote: boolean };
  'player:bonk': { cause: 'hazard' | 'void'; bonks: number };
  'player:respawn': { zone: 1 | 2 | 3 };
  'zone:enter': { zone: 1 | 2 | 3; title: string };
  'zone:swap-start': { from: 1 | 2 | 3; to: 1 | 2 | 3 };
  'zone:swap-ready': { zone: 1 | 2 | 3 };
  'run:finish': { elapsedSec: number; bonks: number; quitEarly: boolean };
  'run:quit': { elapsedSec: number; zone: 1 | 2 | 3 };
  'caption:show': { text: string; durationMs?: number };
  'quality:changed': { tier: 'high' | 'low' };
};

type Listener<P> = (payload: P) => void;

/**
 * Lightweight typed publish/subscribe event bus decoupled from DOM and rendering.
 */
export class EventBus<T extends Record<string, unknown>> {
  private listeners = new Map<keyof T, Set<Listener<never>>>();

  on<K extends keyof T>(event: K, fn: (payload: T[K]) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    const typedFn = fn as Listener<never>;
    set.add(typedFn);
    return () => {
      set.delete(typedFn);
      if (set.size === 0) {
        this.listeners.delete(event);
      }
    };
  }

  emit<K extends keyof T>(event: K, payload: T[K]): void {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) {
      return;
    }
    // Snapshot listeners so unsubscribing inside a callback does not skip siblings.
    for (const fn of Array.from(set)) {
      (fn as Listener<T[K]>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
