import { describe, expect, it, vi } from 'vitest';
import { createFixedLoop, FIXED_DT, MAX_FRAME_DT } from '../../src/core/loop';

describe('createFixedLoop', () => {
  it('advances 0.05s in 3 fixed 1/60s steps and renders with alpha in [0, 1)', () => {
    const step = vi.fn();
    const render = vi.fn();
    const loop = createFixedLoop({ step, render });

    const steps = loop.advance(0.05);

    expect(steps).toBe(3);
    expect(step).toHaveBeenCalledTimes(3);
    for (const call of step.mock.calls) {
      expect(call[0]).toBeCloseTo(FIXED_DT, 10);
    }
    expect(render).toHaveBeenCalledTimes(1);
    const [alpha, frameDt] = render.mock.calls[0] as [number, number];
    expect(alpha).toBeGreaterThanOrEqual(0);
    expect(alpha).toBeLessThan(1);
    expect(frameDt).toBeCloseTo(0.05, 10);
  });

  it('clamps rawDtSec to MAX_FRAME_DT (0.05s) on background-tab resume spikes', () => {
    const step = vi.fn();
    const render = vi.fn();
    const loop = createFixedLoop({ step, render });

    const steps = loop.advance(10.0);

    expect(steps).toBe(3);
    expect(step).toHaveBeenCalledTimes(3);
    expect(render).toHaveBeenCalledTimes(1);
    const [, frameDt] = render.mock.calls[0] as [number, number];
    expect(frameDt).toBe(MAX_FRAME_DT);
  });

  it('skips simulation steps when paused while still invoking render', () => {
    const step = vi.fn();
    const render = vi.fn();
    const loop = createFixedLoop({ step, render });

    loop.setPaused(true);
    expect(loop.isPaused()).toBe(true);

    const steps = loop.advance(0.03);

    expect(steps).toBe(0);
    expect(step).not.toHaveBeenCalled();
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('resets accumulated time and unpauses or preserves state cleanly on reset()', () => {
    const step = vi.fn();
    const render = vi.fn();
    const loop = createFixedLoop({ step, render });

    // Accumulate partial frame < FIXED_DT
    expect(loop.advance(0.01)).toBe(0);
    loop.reset();

    // Another 0.01s after reset should still be below 1/60s
    expect(loop.advance(0.01)).toBe(0);
    expect(step).not.toHaveBeenCalled();
  });

  it('carries over sub-step accumulator across frames and ignores non-positive/NaN dt', () => {
    const step = vi.fn();
    const render = vi.fn();
    const loop = createFixedLoop({ step, render });

    expect(loop.advance(-1)).toBe(0);
    expect(loop.advance(Number.NaN)).toBe(0);
    expect(step).not.toHaveBeenCalled();

    expect(loop.advance(0.01)).toBe(0);
    expect(loop.advance(0.01)).toBe(1);
    expect(step).toHaveBeenCalledTimes(1);
  });
});
