import type { ZoneId } from '../core/assets';

export type RunPhase = 'title' | 'playing' | 'bonk' | 'zone_swap' | 'finish';

export interface RunSnapshot {
  phase: RunPhase;
  zone: ZoneId;
  elapsedSec: number;
  bonks: number;
  abilitiesUsed: number;
  deflected: number;
  propsBlasted: number;
  lastBonkCause: 'hazard' | 'void' | null;
  quitEarly: boolean;
}

export const RESPAWN_DURATION_SEC = 0.35;
const ZERO_EPSILON = 1e-9;

/**
 * Pure deterministic run state machine handling unlimited quick respawns (< 0.4s),
 * zone-swap timer pauses, and early drill termination.
 */
export class RunStateMachine {
  private phase: RunPhase = 'title';
  private zone: ZoneId = 1;
  private elapsedSec = 0;
  private bonks = 0;
  private abilitiesUsed = 0;
  private deflected = 0;
  private propsBlasted = 0;
  private lastBonkCause: 'hazard' | 'void' | null = null;
  private quitEarly = false;
  private bonkRemainingSec = 0;

  start(): void {
    this.phase = 'playing';
    this.zone = 1;
    this.elapsedSec = 0;
    this.bonks = 0;
    this.abilitiesUsed = 0;
    this.deflected = 0;
    this.propsBlasted = 0;
    this.lastBonkCause = null;
    this.quitEarly = false;
    this.bonkRemainingSec = 0;
  }

  tick(dt: number): { respawnReady: boolean } {
    if (dt <= 0) {
      return { respawnReady: false };
    }

    if (this.phase === 'playing') {
      this.elapsedSec += dt;
      return { respawnReady: false };
    }

    if (this.phase === 'bonk') {
      // Run stopwatch continues ticking during bonk/respawn recovery.
      this.elapsedSec += dt;
      this.bonkRemainingSec -= dt;
      if (this.bonkRemainingSec <= ZERO_EPSILON) {
        this.bonkRemainingSec = 0;
        this.phase = 'playing';
        return { respawnReady: true };
      }
      return { respawnReady: false };
    }

    // 'title', 'zone_swap', and 'finish' pause elapsedSec.
    return { respawnReady: false };
  }

  triggerBonk(cause: 'hazard' | 'void', shielded = false): boolean {
    if (this.phase !== 'playing') {
      return false;
    }
    if (cause === 'hazard' && shielded) {
      return false;
    }

    this.phase = 'bonk';
    this.bonks += 1;
    this.lastBonkCause = cause;
    this.bonkRemainingSec = RESPAWN_DURATION_SEC;
    return true;
  }

  recordAbilityUsed(): void {
    if (this.phase === 'playing' || this.phase === 'bonk') {
      this.abilitiesUsed += 1;
    }
  }

  recordDeflected(): void {
    if (this.phase === 'playing' || this.phase === 'bonk') {
      this.deflected += 1;
    }
  }

  recordPropsBlasted(count: number): void {
    if (count > 0 && (this.phase === 'playing' || this.phase === 'bonk')) {
      this.propsBlasted += count;
    }
  }

  enterZoneSwap(_next: ZoneId): void {
    if (this.phase === 'title' || this.phase === 'finish') {
      return;
    }
    this.phase = 'zone_swap';
    this.bonkRemainingSec = 0;
  }

  completeZoneSwap(next: ZoneId): void {
    if (this.phase !== 'zone_swap') {
      return;
    }
    this.zone = next;
    this.phase = 'playing';
    this.bonkRemainingSec = 0;
  }

  finish(): void {
    if (this.phase === 'finish') {
      return;
    }
    this.phase = 'finish';
    this.quitEarly = false;
    this.bonkRemainingSec = 0;
  }

  quit(): void {
    this.phase = 'finish';
    this.quitEarly = true;
    this.bonkRemainingSec = 0;
  }

  getSnapshot(): RunSnapshot {
    return {
      phase: this.phase,
      zone: this.zone,
      elapsedSec: this.elapsedSec,
      bonks: this.bonks,
      abilitiesUsed: this.abilitiesUsed,
      deflected: this.deflected,
      propsBlasted: this.propsBlasted,
      lastBonkCause: this.lastBonkCause,
      quitEarly: this.quitEarly,
    };
  }
}
