import { describe, expect, it } from 'vitest';
import { EarthquakeDirector } from '../../src/game/earthquake';
import { RunStateMachine } from '../../src/game/state';
import { ZONES } from '../../src/game/zones';

describe('RunStateMachine', () => {
  it('starts in title phase and transitions to playing on start()', () => {
    const sm = new RunStateMachine();
    expect(sm.getSnapshot().phase).toBe('title');
    expect(sm.getSnapshot().zone).toBe(1);

    sm.start();
    const snap = sm.getSnapshot();
    expect(snap.phase).toBe('playing');
    expect(snap.zone).toBe(1);
    expect(snap.elapsedSec).toBe(0);
    expect(snap.bonks).toBe(0);
  });

  it('prevents double-increment when triggerBonk is called while already in bonk', () => {
    const sm = new RunStateMachine();
    sm.start();

    expect(sm.triggerBonk('hazard')).toBe(true);
    expect(sm.getSnapshot().phase).toBe('bonk');
    expect(sm.getSnapshot().bonks).toBe(1);
    expect(sm.getSnapshot().lastBonkCause).toBe('hazard');

    // Second bonk while already in bonk phase is ignored
    expect(sm.triggerBonk('void')).toBe(false);
    expect(sm.getSnapshot().bonks).toBe(1);
    expect(sm.getSnapshot().lastBonkCause).toBe('hazard');
  });

  it('blocks hazard bonks when shielded without entering bonk phase', () => {
    const sm = new RunStateMachine();
    sm.start();

    expect(sm.triggerBonk('hazard', true)).toBe(false);
    expect(sm.getSnapshot().phase).toBe('playing');
    expect(sm.getSnapshot().bonks).toBe(0);
    expect(sm.getSnapshot().lastBonkCause).toBeNull();
  });

  it('completes respawn within 0.35s (< 0.4s) while advancing elapsedSec and keeping bonks === 1', () => {
    const sm = new RunStateMachine();
    sm.start();

    sm.tick(2.0);
    expect(sm.triggerBonk('hazard', false)).toBe(true);

    // At 0.30s into bonk, still respawning and elapsedSec keeps advancing
    let res = sm.tick(0.30);
    expect(res.respawnReady).toBe(false);
    expect(sm.getSnapshot().phase).toBe('bonk');
    expect(sm.getSnapshot().elapsedSec).toBeCloseTo(2.30, 5);

    // At 0.35s (< 0.4s), respawn completes and returns to playing
    res = sm.tick(0.05);
    expect(res.respawnReady).toBe(true);
    const snap = sm.getSnapshot();
    expect(snap.phase).toBe('playing');
    expect(snap.elapsedSec).toBeCloseTo(2.35, 5);
    expect(snap.bonks).toBe(1);
  });

  it('pauses elapsedSec during zone_swap until completeZoneSwap(next) is called', () => {
    const sm = new RunStateMachine();
    sm.start();
    sm.tick(10.0);

    sm.enterZoneSwap(2);
    expect(sm.getSnapshot().phase).toBe('zone_swap');

    // Time spent waiting for slow-4G prefetch does not advance elapsedSec
    const swapTick = sm.tick(5.0);
    expect(swapTick.respawnReady).toBe(false);
    expect(sm.getSnapshot().elapsedSec).toBeCloseTo(10.0, 5);
    expect(sm.getSnapshot().phase).toBe('zone_swap');

    sm.completeZoneSwap(2);
    expect(sm.getSnapshot().phase).toBe('playing');
    expect(sm.getSnapshot().zone).toBe(2);

    sm.tick(1.5);
    expect(sm.getSnapshot().elapsedSec).toBeCloseTo(11.5, 5);
  });

  it('transitions directly to finish with quitEarly: true on quit()', () => {
    const sm = new RunStateMachine();
    sm.start();
    sm.tick(12.5);
    sm.recordAbilityUsed();
    sm.recordDeflected();
    sm.recordPropsBlasted(4);

    sm.quit();
    const snap = sm.getSnapshot();
    expect(snap.phase).toBe('finish');
    expect(snap.quitEarly).toBe(true);
    expect(snap.elapsedSec).toBeCloseTo(12.5, 5);
    expect(snap.abilitiesUsed).toBe(1);
    expect(snap.deflected).toBe(1);
    expect(snap.propsBlasted).toBe(4);

    // Further ticks do not advance timer after finish
    sm.tick(5.0);
    expect(sm.getSnapshot().elapsedSec).toBeCloseTo(12.5, 5);
  });

  it('exposes exact zone lengths and mirror floor settings verbatim', () => {
    expect(ZONES[1].title).toBe('BPO Office');
    expect(ZONES[1].lengthM).toBe(180);
    expect(ZONES[1].hasMirrorFloor).toBe(false);

    expect(ZONES[2].title).toBe('Pinoy Mall / Food Court');
    expect(ZONES[2].lengthM).toBe(200);
    expect(ZONES[2].hasMirrorFloor).toBe(true);

    expect(ZONES[3].title).toBe('Rooftop / Skybridge Exit');
    expect(ZONES[3].lengthM).toBe(180);
    expect(ZONES[3].hasMirrorFloor).toBe(false);
  });

  it('samples deterministic earthquake intensity, trauma decay, and hazard spawns', () => {
    const director = new EarthquakeDirector();
    director.addTrauma(0.6);

    const first = director.sample(0, 1);
    expect(first.intensity).toBeGreaterThanOrEqual(0.15);
    expect(first.intensity).toBeLessThanOrEqual(1);
    expect(first.trauma).toBeCloseTo(0.6, 5);
    expect(first.shouldSpawnHazard).toBe(false);

    // Advance time until hazard triggers and trauma decays
    let spawned = false;
    for (let i = 1; i <= 180; i += 1) {
      const s = director.sample(i / 60, 1);
      if (s.shouldSpawnHazard) {
        spawned = true;
      }
      expect(s.intensity).toBeGreaterThanOrEqual(0.15);
      expect(s.intensity).toBeLessThanOrEqual(1);
      expect(Math.abs(s.tiltAngleRad)).toBeLessThan(0.2);
    }
    expect(spawned).toBe(true);
    expect(director.sample(3.5, 1).trauma).toBe(0);

    director.addTrauma(0.9);
    director.reset();
    expect(director.sample(0, 2).trauma).toBe(0);
  });
});
