import { describe, expect, it } from 'vitest';
import {
  createDefaultLoadout,
  isDashActive,
  isShieldActive,
  stepAbilities,
  triggerAbility,
} from '../../src/game/abilities';

describe('Abilities', () => {
  it('initializes default loadout with exact spec cooldowns and durations', () => {
    const loadout = createDefaultLoadout();

    expect(loadout.dash.id).toBe('dash');
    expect(loadout.dash.label).toBe('Tsinelas / Clock-In Dash');
    expect(loadout.dash.cooldownSec).toBe(3.5);
    expect(loadout.dash.durationSec).toBe(0.28);
    expect(loadout.dash.cooldownRemaining).toBe(0);
    expect(loadout.dash.activeRemaining).toBe(0);

    expect(loadout.shield.id).toBe('shield');
    expect(loadout.shield.label).toBe('Monobloc / Book Shield');
    expect(loadout.shield.cooldownSec).toBe(6.0);
    expect(loadout.shield.durationSec).toBe(2.0);
    expect(loadout.shield.cooldownRemaining).toBe(0);
    expect(loadout.shield.activeRemaining).toBe(0);

    expect(loadout.shockwave.id).toBe('shockwave');
    expect(loadout.shockwave.label).toBe('"Bayad Po!" Shockwave');
    expect(loadout.shockwave.cooldownSec).toBe(5.0);
    expect(loadout.shockwave.durationSec).toBe(0.45);
    expect(loadout.shockwave.cooldownRemaining).toBe(0);
    expect(loadout.shockwave.activeRemaining).toBe(0);
  });

  it('gates ability re-triggering until cooldown reaches 0', () => {
    const loadout = createDefaultLoadout();

    expect(triggerAbility(loadout, 'dash')).toBe(true);
    expect(loadout.dash.cooldownRemaining).toBe(3.5);
    expect(loadout.dash.activeRemaining).toBe(0.28);
    expect(isDashActive(loadout)).toBe(true);
    expect(isShieldActive(loadout)).toBe(false);

    // Cannot trigger again while on cooldown
    expect(triggerAbility(loadout, 'dash')).toBe(false);

    // Other abilities remain independent and ready
    expect(triggerAbility(loadout, 'shield')).toBe(true);
    expect(isShieldActive(loadout)).toBe(true);
    expect(triggerAbility(loadout, 'shield')).toBe(false);
  });

  it('expires active duration before cooldown and emits ready id exactly once', () => {
    const loadout = createDefaultLoadout();
    expect(triggerAbility(loadout, 'dash')).toBe(true);
    expect(triggerAbility(loadout, 'shockwave')).toBe(true);

    // Step 0.30s: dash active (0.28s) expires, shockwave active (0.45s) remains
    let ready = stepAbilities(loadout, 0.30);
    expect(ready).toEqual([]);
    expect(isDashActive(loadout)).toBe(false);
    expect(loadout.dash.activeRemaining).toBe(0);
    expect(loadout.shockwave.activeRemaining).toBeCloseTo(0.15, 5);
    expect(loadout.dash.cooldownRemaining).toBeCloseTo(3.2, 5);

    // Step 3.20s more (total 3.50s): dash becomes ready once
    ready = stepAbilities(loadout, 3.20);
    expect(ready).toEqual(['dash']);
    expect(loadout.dash.cooldownRemaining).toBe(0);
    expect(loadout.shockwave.cooldownRemaining).toBeCloseTo(1.5, 5);

    // Stepping again does NOT re-emit dash, and emits shockwave once it hits 0
    ready = stepAbilities(loadout, 1.5);
    expect(ready).toEqual(['shockwave']);
    expect(loadout.shockwave.cooldownRemaining).toBe(0);

    // Further steps emit nothing when all abilities are already ready
    expect(stepAbilities(loadout, 1.0)).toEqual([]);

    // Now dash can be triggered again
    expect(triggerAbility(loadout, 'dash')).toBe(true);
  });

  it('tracks shield active state accurately across its 2.0s duration and 6.0s cooldown', () => {
    const loadout = createDefaultLoadout();
    expect(triggerAbility(loadout, 'shield')).toBe(true);
    expect(isShieldActive(loadout)).toBe(true);

    stepAbilities(loadout, 1.99);
    expect(isShieldActive(loadout)).toBe(true);

    const readyMid = stepAbilities(loadout, 0.02);
    expect(readyMid).toEqual([]);
    expect(isShieldActive(loadout)).toBe(false);
    expect(loadout.shield.cooldownRemaining).toBeCloseTo(3.99, 5);

    const readyEnd = stepAbilities(loadout, 4.0);
    expect(readyEnd).toEqual(['shield']);
    expect(loadout.shield.cooldownRemaining).toBe(0);
  });
});
