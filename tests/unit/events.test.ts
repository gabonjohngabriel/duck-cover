import { describe, expect, it, vi } from 'vitest';
import { EventBus, type GameEventMap } from '../../src/core/events';

describe('EventBus', () => {
  it('delivers typed payloads to subscribers', () => {
    const bus = new EventBus<GameEventMap>();
    const onAbility = vi.fn();
    const onZoneEnter = vi.fn();

    bus.on('ability:triggered', onAbility);
    bus.on('zone:enter', onZoneEnter);

    bus.emit('ability:triggered', { id: 'dash' });
    bus.emit('zone:enter', { zone: 2, title: 'Pinoy Mall / Food Court' });

    expect(onAbility).toHaveBeenCalledTimes(1);
    expect(onAbility).toHaveBeenCalledWith({ id: 'dash' });
    expect(onZoneEnter).toHaveBeenCalledTimes(1);
    expect(onZoneEnter).toHaveBeenCalledWith({
      zone: 2,
      title: 'Pinoy Mall / Food Court',
    });
  });

  it('unsubscribes only the targeted listener', () => {
    const bus = new EventBus<GameEventMap>();
    const first = vi.fn();
    const second = vi.fn();

    const offFirst = bus.on('player:bonk', first);
    bus.on('player:bonk', second);

    offFirst();
    bus.emit('player:bonk', { cause: 'hazard', bonks: 1 });

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledWith({ cause: 'hazard', bonks: 1 });
  });

  it('clears all listeners on clear()', () => {
    const bus = new EventBus<GameEventMap>();
    const onJump = vi.fn();
    const onFinish = vi.fn();

    bus.on('player:jump', onJump);
    bus.on('run:finish', onFinish);

    bus.clear();

    bus.emit('player:jump', { coyote: false });
    bus.emit('run:finish', { elapsedSec: 72.5, bonks: 0, quitEarly: false });

    expect(onJump).not.toHaveBeenCalled();
    expect(onFinish).not.toHaveBeenCalled();
  });

  it('safely handles unsubscribing inside an emit callback without skipping siblings', () => {
    const bus = new EventBus<GameEventMap>();
    const second = vi.fn();
    let unsubFirst: (() => void) | undefined;

    unsubFirst = bus.on('quality:changed', () => {
      unsubFirst?.();
    });
    bus.on('quality:changed', second);

    bus.emit('quality:changed', { tier: 'low' });

    expect(second).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledWith({ tier: 'low' });
  });
});
