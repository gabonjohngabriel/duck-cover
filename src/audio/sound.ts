const MASTER_GAIN = 0.32;

type AudioContextConstructor = new () => AudioContext;

function resolveAudioContextCtor(): AudioContextConstructor | null {
  const g = globalThis as unknown as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

/**
 * Procedural Web Audio synthesizer for zero-asset, copyright-safe game SFX.
 * Fails gracefully when AudioContext is missing, blocked, or suspended.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private disposed = false;

  unlock(): void {
    if (this.disposed) {
      return;
    }

    if (!this.ctx) {
      const Ctor = resolveAudioContextCtor();
      if (!Ctor) {
        return;
      }
      try {
        const ctx = new Ctor();
        const gain = ctx.createGain();
        gain.gain.value = this.muted ? 0 : MASTER_GAIN;
        gain.connect(ctx.destination);
        this.ctx = ctx;
        this.masterGain = gain;
      } catch {
        this.ctx = null;
        this.masterGain = null;
        return;
      }
    }

    if (this.ctx.state === 'suspended') {
      try {
        void this.ctx.resume().catch(() => {
          // Ignore autoplay restriction rejections until next user gesture.
        });
      } catch {
        // Ignore synchronous resume failures.
      }
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      try {
        this.masterGain.gain.setValueAtTime(muted ? 0 : MASTER_GAIN, this.ctx.currentTime);
      } catch {
        this.masterGain.gain.value = muted ? 0 : MASTER_GAIN;
      }
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  playJump(): void {
    const audio = this.getActiveAudio();
    if (!audio) {
      return;
    }
    this.safePlay(() => {
      const { ctx, out } = audio;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(540, now + 0.12);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.38, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.15);
    });
  }

  playDash(): void {
    const audio = this.getActiveAudio();
    if (!audio) {
      return;
    }
    this.safePlay(() => {
      const { ctx, out } = audio;
      const now = ctx.currentTime;

      // Filtered noise whoosh
      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(650, now);
      filter.frequency.exponentialRampToValueAtTime(2600, now + 0.16);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.001, now);
      noiseGain.gain.linearRampToValueAtTime(0.42, now + 0.02);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(out);
      noise.start(now);
      noise.stop(now + 0.2);

      // Speed snap tone
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(290, now);
      osc.frequency.exponentialRampToValueAtTime(720, now + 0.11);
      oscGain.gain.setValueAtTime(0.001, now);
      oscGain.gain.linearRampToValueAtTime(0.18, now + 0.01);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

      osc.connect(oscGain);
      oscGain.connect(out);
      osc.start(now);
      osc.stop(now + 0.14);
    });
  }

  playShield(): void {
    const audio = this.getActiveAudio();
    if (!audio) {
      return;
    }
    this.safePlay(() => {
      const { ctx, out } = audio;
      const now = ctx.currentTime;
      const freqs = [440, 660];

      for (const freq of freqs) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * 0.9, now);
        osc.frequency.exponentialRampToValueAtTime(freq, now + 0.08);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.22, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

        osc.connect(gain);
        gain.connect(out);
        osc.start(now);
        osc.stop(now + 0.31);
      }
    });
  }

  playShockwave(): void {
    const audio = this.getActiveAudio();
    if (!audio) {
      return;
    }
    this.safePlay(() => {
      const { ctx, out } = audio;
      const now = ctx.currentTime;

      // Sub-bass boom
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(165, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.32);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.55, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.35);

      // Burst transient
      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(220, now + 0.22);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.32, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(out);
      noise.start(now);
      noise.stop(now + 0.25);
    });
  }

  playBonk(): void {
    const audio = this.getActiveAudio();
    if (!audio) {
      return;
    }
    this.safePlay(() => {
      const { ctx, out } = audio;
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(230, now);
      osc.frequency.exponentialRampToValueAtTime(78, now + 0.17);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.48, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.19);
    });
  }

  playDeflect(): void {
    const audio = this.getActiveAudio();
    if (!audio) {
      return;
    }
    this.safePlay(() => {
      const { ctx, out } = audio;
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(760, now);
      osc.frequency.exponentialRampToValueAtTime(1180, now + 0.09);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.32, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.16);
    });
  }

  playAlarm(): void {
    const audio = this.getActiveAudio();
    if (!audio) {
      return;
    }
    this.safePlay(() => {
      const { ctx, out } = audio;
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(740, now);
      osc.frequency.setValueAtTime(554, now + 0.12);
      osc.frequency.setValueAtTime(740, now + 0.24);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1800, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.24, now + 0.02);
      gain.gain.setValueAtTime(0.24, now + 0.32);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.39);
    });
  }

  playFinish(): void {
    const audio = this.getActiveAudio();
    if (!audio) {
      return;
    }
    this.safePlay(() => {
      const { ctx, out } = audio;
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5];

      notes.forEach((freq, i) => {
        const t = now + i * 0.075;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.28, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

        osc.connect(gain);
        gain.connect(out);
        osc.start(t);
        osc.stop(t + 0.25);
      });
    });
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    try {
      this.masterGain?.disconnect();
    } catch {
      // Ignore disconnect errors.
    }
    if (this.ctx) {
      try {
        void this.ctx.close().catch(() => {
          // Ignore close errors.
        });
      } catch {
        // Ignore synchronous close errors.
      }
    }
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;
  }

  private getActiveAudio(): { ctx: AudioContext; out: GainNode } | null {
    if (this.disposed || this.muted) {
      return null;
    }
    if (!this.ctx || !this.masterGain) {
      return null;
    }
    if (this.ctx.state !== 'running') {
      return null;
    }
    return { ctx: this.ctx, out: this.masterGain };
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer) {
      return this.noiseBuffer;
    }
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * 0.35));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private safePlay(fn: () => void): void {
    try {
      fn();
    } catch {
      // Never propagate Web Audio failures into gameplay.
    }
  }
}
