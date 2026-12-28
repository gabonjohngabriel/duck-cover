export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;

export interface FixedLoopOptions {
  fixedDt?: number;
  maxFrameDt?: number;
  step: (dt: number) => void;
  render: (alpha: number, frameDt: number) => void;
}

export interface FixedLoop {
  advance(rawDtSec: number): number;
  setPaused(paused: boolean): void;
  reset(): void;
  isPaused(): boolean;
}

/**
 * Creates a deterministic fixed-timestep simulation loop with clamped frame deltas
 * to prevent spiral-of-death spikes when resuming from background tabs.
 */
export function createFixedLoop(opts: FixedLoopOptions): FixedLoop {
  const fixedDt = opts.fixedDt ?? FIXED_DT;
  const maxFrameDt = opts.maxFrameDt ?? MAX_FRAME_DT;

  if (!Number.isFinite(fixedDt) || fixedDt <= 0) {
    throw new RangeError('fixedDt must be a positive finite number');
  }
  if (!Number.isFinite(maxFrameDt) || maxFrameDt < 0) {
    throw new RangeError('maxFrameDt must be a non-negative finite number');
  }

  let accumulator = 0;
  let paused = false;

  return {
    advance(rawDtSec: number): number {
      const sanitized = Number.isFinite(rawDtSec) && rawDtSec > 0 ? rawDtSec : 0;
      const frameDt = Math.min(sanitized, maxFrameDt);

      if (paused) {
        const alpha = Math.min(Math.max(0, accumulator / fixedDt), 1 - Number.EPSILON);
        opts.render(alpha, 0);
        return 0;
      }

      accumulator += frameDt;
      let steps = 0;
      // Tolerance avoids dropping the final fixed step when float sums trail by ~1e-17.
      const eps = 1e-12;
      while (accumulator >= fixedDt - eps) {
        opts.step(fixedDt);
        accumulator = Math.max(0, accumulator - fixedDt);
        steps += 1;
      }

      const alpha = Math.min(Math.max(0, accumulator / fixedDt), 1 - Number.EPSILON);
      opts.render(alpha, frameDt);
      return steps;
    },

    setPaused(nextPaused: boolean): void {
      paused = nextPaused;
    },

    reset(): void {
      accumulator = 0;
    },

    isPaused(): boolean {
      return paused;
    },
  };
}
