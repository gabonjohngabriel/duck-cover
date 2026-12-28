export type AbilityId = 'dash' | 'shield' | 'shockwave';

export interface AbilitySlot {
  readonly id: AbilityId;
  readonly label: string;
  readonly cooldownSec: number;
  readonly durationSec: number;
  cooldownRemaining: number;
  activeRemaining: number;
}

export interface AbilityLoadout {
  dash: AbilitySlot;
  shield: AbilitySlot;
  shockwave: AbilitySlot;
}

const ZERO_EPSILON = 1e-9;

function clampTimer(value: number): number {
  return value <= ZERO_EPSILON ? 0 : value;
}

/**
 * Creates the default 3-ability meme loadout with verbatim spec timings.
 */
export function createDefaultLoadout(): AbilityLoadout {
  return {
    dash: {
      id: 'dash',
      label: 'Tsinelas / Clock-In Dash',
      cooldownSec: 3.5,
      durationSec: 0.28,
      cooldownRemaining: 0,
      activeRemaining: 0,
    },
    shield: {
      id: 'shield',
      label: 'Monobloc / Book Shield',
      cooldownSec: 6.0,
      durationSec: 2.0,
      cooldownRemaining: 0,
      activeRemaining: 0,
    },
    shockwave: {
      id: 'shockwave',
      label: '"Bayad Po!" Shockwave',
      cooldownSec: 5.0,
      durationSec: 0.45,
      cooldownRemaining: 0,
      activeRemaining: 0,
    },
  };
}

/**
 * Attempts to activate an ability if its cooldown has reached 0.
 */
export function triggerAbility(loadout: AbilityLoadout, id: AbilityId): boolean {
  const slot = loadout[id];
  if (slot.cooldownRemaining > 0) {
    return false;
  }
  slot.cooldownRemaining = slot.cooldownSec;
  slot.activeRemaining = slot.durationSec;
  return true;
}

/**
 * Advances active and cooldown timers by `dt` seconds.
 * Returns the ability ids that transitioned from cooling down to ready (`0`) on this step.
 */
export function stepAbilities(loadout: AbilityLoadout, dt: number): AbilityId[] {
  if (dt <= 0) {
    return [];
  }

  const becameReady: AbilityId[] = [];
  const slots: AbilitySlot[] = [loadout.dash, loadout.shield, loadout.shockwave];

  for (const slot of slots) {
    if (slot.activeRemaining > 0) {
      slot.activeRemaining = clampTimer(slot.activeRemaining - dt);
    }

    if (slot.cooldownRemaining > 0) {
      slot.cooldownRemaining = clampTimer(slot.cooldownRemaining - dt);
      if (slot.cooldownRemaining === 0) {
        becameReady.push(slot.id);
      }
    }
  }

  return becameReady;
}

export function isShieldActive(loadout: AbilityLoadout): boolean {
  return loadout.shield.activeRemaining > 0;
}

export function isDashActive(loadout: AbilityLoadout): boolean {
  return loadout.dash.activeRemaining > 0;
}
