export type QualityTier = 'high' | 'low';

export interface QualityProfile {
  tier: QualityTier;
  pixelRatioCap: number;
  maxVisibleTris: number;
  maxDrawCalls: number;
  maxActiveDebris: number;
  useShadowMap: boolean;
  useBloom: boolean;
  useMallMirror: boolean;
}

const QUALITY_PROFILES: Record<QualityTier, QualityProfile> = {
  high: {
    tier: 'high',
    pixelRatioCap: 1.75,
    maxVisibleTris: 90000,
    maxDrawCalls: 110,
    maxActiveDebris: 48,
    useShadowMap: true,
    useBloom: true,
    useMallMirror: true,
  },
  low: {
    tier: 'low',
    pixelRatioCap: 1.25,
    maxVisibleTris: 45000,
    maxDrawCalls: 60,
    maxActiveDebris: 24,
    useShadowMap: false,
    useBloom: false,
    useMallMirror: false,
  },
};

const WARMUP_FRAMES = 120;
const ROLLING_WINDOW_FRAMES = 90;
const DOWNGRADE_FPS_THRESHOLD = 42;
const MIN_FRAME_MS = 0.1;

const LOW_END_GPU_PATTERN =
  /mali-?g(?:31|5[0-2])|mali-?t\d+|adreno\s*\(?(?:tm)?\)?\s*(?:[345]\d\d|61[0-9])|swiftshader|llvmpipe|powervr/i;

/**
 * Selects the initial rendering quality tier from hardware and device signals.
 */
export function detectInitialTier(signals: {
  isMobile: boolean;
  deviceMemory?: number;
  gpuRenderer?: string;
}): QualityTier {
  if (!signals.isMobile) {
    return 'high';
  }
  if (signals.deviceMemory !== undefined && signals.deviceMemory <= 4) {
    return 'low';
  }
  if (signals.gpuRenderer && LOW_END_GPU_PATTERN.test(signals.gpuRenderer)) {
    return 'low';
  }
  return 'high';
}

function computeMedian(values: readonly number[]): number {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  if (sorted.length % 2 === 0) {
    return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
  }
  return sorted[mid] ?? 0;
}

/**
 * Tracks frame durations after warm-up and triggers a one-way auto-downgrade
 * from 'high' to 'low' if the 90-frame rolling median FPS falls below 42 fps.
 */
export class QualityMonitor {
  private tier: QualityTier;
  private readonly onChange?: (tier: QualityTier) => void;
  private warmupFramesSeen = 0;
  private readonly fpsWindow: number[] = [];
  private autoDowngradeLocked = false;

  constructor(initial: QualityTier, onChange?: (tier: QualityTier) => void) {
    this.tier = initial;
    this.onChange = onChange;
  }

  recordFrameMs(ms: number): QualityTier {
    if (this.tier === 'low' || this.autoDowngradeLocked) {
      return this.tier;
    }
    if (!Number.isFinite(ms) || ms < 0) {
      return this.tier;
    }
    if (this.warmupFramesSeen < WARMUP_FRAMES) {
      this.warmupFramesSeen += 1;
      return this.tier;
    }

    const fps = 1000 / Math.max(ms, MIN_FRAME_MS);
    this.fpsWindow.push(fps);
    if (this.fpsWindow.length > ROLLING_WINDOW_FRAMES) {
      this.fpsWindow.shift();
    }

    if (
      this.fpsWindow.length === ROLLING_WINDOW_FRAMES &&
      computeMedian(this.fpsWindow) < DOWNGRADE_FPS_THRESHOLD
    ) {
      this.autoDowngradeLocked = true;
      this.tier = 'low';
      this.onChange?.('low');
    }

    return this.tier;
  }

  forceTier(tier: QualityTier): void {
    // Clear stale frame samples and lock out auto-downgrade on manual HQ override.
    this.fpsWindow.length = 0;
    if (tier === 'high') {
      this.autoDowngradeLocked = true;
    }
    if (this.tier !== tier) {
      this.tier = tier;
      this.onChange?.(tier);
    }
  }

  getProfile(): QualityProfile {
    return { ...QUALITY_PROFILES[this.tier] };
  }
}
