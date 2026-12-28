import { describe, expect, it, vi } from 'vitest';
import {
  detectInitialTier,
  QualityMonitor,
  type QualityProfile,
} from '../../src/core/quality';

const EXPECTED_HIGH_PROFILE: QualityProfile = {
  tier: 'high',
  pixelRatioCap: 1.75,
  maxVisibleTris: 90000,
  maxDrawCalls: 110,
  maxActiveDebris: 48,
  useShadowMap: true,
  useBloom: true,
  useMallMirror: true,
};

const EXPECTED_LOW_PROFILE: QualityProfile = {
  tier: 'low',
  pixelRatioCap: 1.25,
  maxVisibleTris: 45000,
  maxDrawCalls: 60,
  maxActiveDebris: 24,
  useShadowMap: false,
  useBloom: false,
  useMallMirror: false,
};

describe('detectInitialTier', () => {
  it('returns high on desktop even without memory/GPU details', () => {
    expect(detectInitialTier({ isMobile: false })).toBe('high');
  });

  it('returns low on mobile with deviceMemory <= 4', () => {
    expect(
      detectInitialTier({
        isMobile: true,
        deviceMemory: 4,
        gpuRenderer: 'Adreno (TM) 740',
      }),
    ).toBe('low');
  });

  it('returns high on mobile with deviceMemory 8 and non-low-end GPU', () => {
    expect(
      detectInitialTier({
        isMobile: true,
        deviceMemory: 8,
        gpuRenderer: 'Adreno (TM) 740',
      }),
    ).toBe('high');
  });

  it.each(['Mali-G52', 'Adreno (TM) 610', 'Google SwiftShader'])(
    'returns low on mobile with known low-end GPU (%s)',
    (gpuRenderer) => {
      expect(
        detectInitialTier({
          isMobile: true,
          deviceMemory: 8,
          gpuRenderer,
        }),
      ).toBe('low');
    },
  );
});

describe('QualityMonitor', () => {
  it('returns exact spec profiles for high and low tiers', () => {
    const highMonitor = new QualityMonitor('high');
    expect(highMonitor.getProfile()).toEqual(EXPECTED_HIGH_PROFILE);

    const lowMonitor = new QualityMonitor('low');
    expect(lowMonitor.getProfile()).toEqual(EXPECTED_LOW_PROFILE);
  });

  it('ignores the first 120 warm-up frames even if slow', () => {
    const onChange = vi.fn();
    const monitor = new QualityMonitor('high', onChange);

    for (let i = 0; i < 120; i += 1) {
      expect(monitor.recordFrameMs(50)).toBe('high');
    }

    expect(onChange).not.toHaveBeenCalled();
    expect(monitor.getProfile().tier).toBe('high');
  });

  it('downgrades once to low when 90-frame rolling median FPS drops below 42 after warm-up', () => {
    const onChange = vi.fn();
    const monitor = new QualityMonitor('high', onChange);

    // 120 warm-up frames (fast or mixed, ignored)
    for (let i = 0; i < 120; i += 1) {
      monitor.recordFrameMs(16.67);
    }

    // Feed 89 slow frames (~30 fps = 33.33 ms): window not full yet
    for (let i = 0; i < 89; i += 1) {
      expect(monitor.recordFrameMs(33.33)).toBe('high');
    }
    expect(onChange).not.toHaveBeenCalled();

    // 90th post-warmup slow frame triggers downgrade (< 42 fps)
    expect(monitor.recordFrameMs(33.33)).toBe('low');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('low');
    expect(monitor.getProfile()).toEqual(EXPECTED_LOW_PROFILE);

    // Subsequent slow frames do not re-fire onChange
    for (let i = 0; i < 30; i += 1) {
      expect(monitor.recordFrameMs(40)).toBe('low');
    }
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('does not oscillate back up on fast frames unless forceTier("high") is called', () => {
    const onChange = vi.fn();
    const monitor = new QualityMonitor('high', onChange);

    for (let i = 0; i < 120; i += 1) {
      monitor.recordFrameMs(16.67);
    }
    for (let i = 0; i < 90; i += 1) {
      monitor.recordFrameMs(30); // ~33.3 fps < 42
    }
    expect(monitor.getProfile().tier).toBe('low');
    expect(onChange).toHaveBeenCalledTimes(1);

    // Feed 200 fast frames (60 fps = 16.67 ms): stays low
    for (let i = 0; i < 200; i += 1) {
      expect(monitor.recordFrameMs(16.67)).toBe('low');
    }
    expect(monitor.getProfile().tier).toBe('low');
    expect(onChange).toHaveBeenCalledTimes(1);

    // Manual override restores high and locks out future auto-downgrades
    monitor.forceTier('high');
    expect(monitor.getProfile()).toEqual(EXPECTED_HIGH_PROFILE);
    expect(onChange).toHaveBeenLastCalledWith('high');
    const callsAfterManualHigh = onChange.mock.calls.length;

    // Subsequent slow frames after forceTier('high') do NOT auto-downgrade back to low
    for (let i = 0; i < 150; i += 1) {
      expect(monitor.recordFrameMs(40)).toBe('high');
    }
    expect(monitor.getProfile().tier).toBe('high');
    expect(onChange).toHaveBeenCalledTimes(callsAfterManualHigh);
  });

  it('uses rolling 90-frame median rather than mean or single-frame spikes', () => {
    const onChange = vi.fn();
    const monitor = new QualityMonitor('high', onChange);

    for (let i = 0; i < 120; i += 1) {
      monitor.recordFrameMs(16.67);
    }

    // 44 huge spikes (200 ms = 5 fps) + 46 fast frames (16.67 ms = 60 fps):
    // median is 60 fps (>= 42), so must NOT downgrade.
    for (let i = 0; i < 44; i += 1) {
      monitor.recordFrameMs(200);
    }
    for (let i = 0; i < 46; i += 1) {
      monitor.recordFrameMs(16.67);
    }
    expect(monitor.getProfile().tier).toBe('high');
    expect(onChange).not.toHaveBeenCalled();

    // Feed 46 slow frames (30 ms = 33.33 fps) to push fast frames out of the 90-frame window
    // (window now has 44 fast frames and 46 slow frames -> median 33.33 fps < 42).
    for (let i = 0; i < 46; i += 1) {
      monitor.recordFrameMs(30);
    }
    expect(monitor.getProfile().tier).toBe('low');
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
