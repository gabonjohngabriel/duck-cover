import type { ZoneId } from '../core/assets';

export interface EarthquakeSample {
  intensity: number;
  tiltAngleRad: number;
  trauma: number;
  shouldSpawnHazard: boolean;
}

const ZONE_BASE_INTENSITY: Record<ZoneId, number> = {
  1: 0.45,
  2: 0.65,
  3: 0.85,
};

const ZONE_BASE_SPAWN_INTERVAL_SEC: Record<ZoneId, number> = {
  1: 1.65,
  2: 1.35,
  3: 1.05,
};

const TRAUMA_DECAY_PER_SEC = 0.85;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * Deterministic seismic wave generator controlling camera trauma,
 * tilting hazard curves, and falling debris cadence per zone.
 */
export class EarthquakeDirector {
  private trauma = 0;
  private lastTimeSec: number | null = null;
  private nextHazardTimeSec: number | null = null;

  sample(timeSec: number, zone: ZoneId): EarthquakeSample {
    const t = Math.max(0, timeSec);
    const dt = this.lastTimeSec === null ? 0 : Math.max(0, t - this.lastTimeSec);
    this.lastTimeSec = t;

    if (dt > 0 && this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - dt * TRAUMA_DECAY_PER_SEC);
    }

    const baseIntensity = ZONE_BASE_INTENSITY[zone];
    const wave = 0.22 * Math.sin(t * 1.3) + 0.12 * Math.sin(t * 3.1 + 0.7);
    const intensity = clamp01(Math.max(0.15, baseIntensity + wave));

    const tiltFreq = 1.15 + zone * 0.25;
    const maxTiltRad = 0.06 + zone * 0.025;
    const tiltAngleRad =
      Math.sin(t * tiltFreq) * maxTiltRad * (0.65 + 0.35 * intensity);

    const baseInterval = ZONE_BASE_SPAWN_INTERVAL_SEC[zone];
    const interval = baseInterval * (1.15 - 0.35 * intensity);

    let shouldSpawnHazard = false;
    if (this.nextHazardTimeSec === null) {
      this.nextHazardTimeSec = t + interval;
    } else if (t >= this.nextHazardTimeSec) {
      shouldSpawnHazard = true;
      this.nextHazardTimeSec = t + interval;
    }

    return {
      intensity,
      tiltAngleRad,
      trauma: this.trauma,
      shouldSpawnHazard,
    };
  }

  addTrauma(amount: number): void {
    if (amount <= 0) {
      return;
    }
    this.trauma = clamp01(this.trauma + amount);
  }

  reset(): void {
    this.trauma = 0;
    this.lastTimeSec = null;
    this.nextHazardTimeSec = null;
  }
}
