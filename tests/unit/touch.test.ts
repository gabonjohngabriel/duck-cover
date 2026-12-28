import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachInputListeners, TouchRouter } from '../../src/ui/touch';
import { SoundEngine } from '../../src/audio/sound';

describe('TouchRouter', () => {
  it('routes floating left-thumbstick steering and isolated multi-touch jump/ability buttons', () => {
    const router = new TouchRouter();

    // Pointer 1 starts on left 45% (x=80, viewportW=390 -> 45% is 175.5)
    router.pointerDown(1, 80, 500, 390);
    expect(router.getStickState()).toEqual({
      active: true,
      originX: 80,
      originY: 500,
      dx: 0,
      dy: 0,
      steerX: 0,
      throttleY: 0,
    });

    // Drag right by dx=45 -> steerX > 0.5
    router.pointerMove(1, 125, 500);
    let stick = router.getStickState();
    expect(stick.active).toBe(true);
    expect(stick.dx).toBe(45);
    expect(stick.dy).toBe(0);
    expect(stick.steerX).toBeGreaterThan(0.5);
    expect(stick.throttleY).toBe(0);

    // While pointer 1 stays held, pointer 2 taps 'jump'
    router.pointerDown(2, 340, 520, 390, 'jump');
    let snap = router.consumeSnapshot();
    expect(snap.jumpPressed).toBe(true);
    expect(snap.jumpHeld).toBe(true);
    expect(snap.steerX).toBeGreaterThan(0.5);
    expect(snap.abilityQueue).toEqual([]);

    // One-shot jumpPressed clears on next snapshot while jumpHeld and steering stay active
    snap = router.consumeSnapshot();
    expect(snap.jumpPressed).toBe(false);
    expect(snap.jumpHeld).toBe(true);
    expect(snap.steerX).toBeGreaterThan(0.5);

    // Pointer 3 taps 'shockwave' -> queues 'shockwave'
    router.pointerDown(3, 300, 440, 390, 'shockwave');
    // Lifting pointer 2 releases jumpHeld without canceling pointer 1 steering
    router.pointerUp(2);
    snap = router.consumeSnapshot();
    expect(snap.abilityQueue).toEqual(['shockwave']);
    expect(snap.jumpHeld).toBe(false);
    expect(snap.steerX).toBeGreaterThan(0.5);
    expect(router.getStickState().active).toBe(true);

    // Lifting pointer 3 does not affect pointer 1 steering
    router.pointerUp(3);
    expect(router.getStickState().active).toBe(true);

    // Lifting pointer 1 resets stick
    router.pointerUp(1);
    stick = router.getStickState();
    expect(stick.active).toBe(false);
    expect(stick.steerX).toBe(0);
    expect(stick.throttleY).toBe(0);

    snap = router.consumeSnapshot();
    expect(snap.steerX).toBe(0);
    expect(snap.throttleY).toBe(0);
    expect(snap.abilityQueue).toEqual([]);
  });

  it('respects deadzone, maxRadius clamping, upward throttle, and left-zone boundary', () => {
    const router = new TouchRouter({ maxRadiusPx: 56, deadzonePx: 6, leftZoneFraction: 0.45 });

    // Touch outside left 45% without targetRole does not activate stick
    router.pointerDown(10, 220, 400, 390);
    expect(router.getStickState().active).toBe(false);

    // Touch inside left 45% activates stick
    router.pointerDown(1, 100, 400, 390);
    expect(router.getStickState().active).toBe(true);

    // Second pointer on left 45% does not hijack active stick
    router.pointerDown(4, 50, 420, 390);
    router.pointerMove(4, 100, 420);
    expect(router.getStickState().originX).toBe(100);
    expect(router.getStickState().steerX).toBe(0);

    // Movement within deadzone produces 0 steer/throttle
    router.pointerMove(1, 104, 398);
    expect(router.getStickState().steerX).toBe(0);
    expect(router.getStickState().throttleY).toBe(0);

    // Drag straight up beyond maxRadius clamps dy to -56 and throttleY to +1
    router.pointerMove(1, 100, 250);
    const stick = router.getStickState();
    expect(stick.dx).toBe(0);
    expect(stick.dy).toBe(-56);
    expect(stick.steerX).toBeCloseTo(0, 5);
    expect(stick.throttleY).toBeCloseTo(1, 5);
  });

  it('supports desktop keyboard fallback mappings and one-shot edge triggers', () => {
    const router = new TouchRouter();

    router.setKey('KeyW', true);
    router.setKey('KeyD', true);
    router.setKey('Space', true);
    router.setKey('Digit1', true);
    router.setKey('ShiftLeft', true);
    router.setKey('Digit2', true);
    router.setKey('KeyE', true);
    router.setKey('Digit3', true);
    router.setKey('KeyF', true);
    router.setKey('KeyR', true);

    let snap = router.consumeSnapshot();
    expect(snap.throttleY).toBe(1);
    expect(snap.steerX).toBe(1);
    expect(snap.jumpPressed).toBe(true);
    expect(snap.jumpHeld).toBe(true);
    expect(snap.abilityQueue).toEqual(['dash', 'dash', 'shield', 'shield', 'shockwave', 'shockwave']);
    expect(snap.respawnPressed).toBe(true);

    // Key repeat while held does not re-trigger one-shots
    router.setKey('Space', true);
    router.setKey('KeyR', true);
    router.setKey('Digit1', true);

    snap = router.consumeSnapshot();
    expect(snap.throttleY).toBe(1);
    expect(snap.steerX).toBe(1);
    expect(snap.jumpPressed).toBe(false);
    expect(snap.jumpHeld).toBe(true);
    expect(snap.abilityQueue).toEqual([]);
    expect(snap.respawnPressed).toBe(false);

    // Secondary ability keys J/K/L and Arrow keys
    router.reset();
    router.setKey('ArrowLeft', true);
    router.setKey('ArrowDown', true);
    router.setKey('KeyJ', true);
    router.setKey('KeyK', true);
    router.setKey('KeyL', true);

    snap = router.consumeSnapshot();
    expect(snap.steerX).toBe(-1);
    expect(snap.throttleY).toBe(-1);
    expect(snap.abilityQueue).toEqual(['dash', 'shield', 'shockwave']);

    // Releasing Space clears jumpHeld
    router.setKey('Space', false);
    expect(router.consumeSnapshot().jumpHeld).toBe(false);
  });

  it('attachInputListeners binds pointer/key events, fires onFirstGesture once, and cleans up', () => {
    type Handler = (e: unknown) => void;
    function createMockTarget() {
      const map = new Map<string, Set<Handler>>();
      return {
        addEventListener(type: string, fn: Handler) {
          let set = map.get(type);
          if (!set) {
            set = new Set();
            map.set(type, set);
          }
          set.add(fn);
        },
        removeEventListener(type: string, fn: Handler) {
          map.get(type)?.delete(fn);
        },
        dispatch(type: string, event: Record<string, unknown>) {
          for (const fn of map.get(type) ?? []) {
            fn({ preventDefault: vi.fn(), stopPropagation: vi.fn(), ...event });
          }
        },
        listenerCount(type: string) {
          return map.get(type)?.size ?? 0;
        },
      };
    }

    const win = Object.assign(createMockTarget(), { innerWidth: 390 });
    const doc = Object.assign(createMockTarget(), { defaultView: win, visibilityState: 'visible' });
    const surface = Object.assign(createMockTarget(), {
      ownerDocument: doc,
      clientWidth: 390,
      setPointerCapture: vi.fn(),
    });
    const jumpBtn = Object.assign(createMockTarget(), { setPointerCapture: vi.fn() });

    const router = new TouchRouter();
    const onFirstGesture = vi.fn();

    const detach = attachInputListeners(
      surface as unknown as HTMLElement,
      { jump: jumpBtn as unknown as HTMLElement },
      router,
      onFirstGesture,
    );

    surface.dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', button: 0, clientX: 80, clientY: 500, target: surface });
    win.dispatch('pointermove', { pointerId: 1, clientX: 125, clientY: 500 });
    jumpBtn.dispatch('pointerdown', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 340, clientY: 520, target: jumpBtn });

    expect(onFirstGesture).toHaveBeenCalledTimes(1);
    const snap = router.consumeSnapshot();
    expect(snap.steerX).toBeGreaterThan(0.5);
    expect(snap.jumpPressed).toBe(true);
    expect(snap.jumpHeld).toBe(true);

    detach();
    expect(surface.listenerCount('pointerdown')).toBe(0);
    expect(jumpBtn.listenerCount('pointerdown')).toBe(0);
    expect(win.listenerCount('keydown')).toBe(0);
    expect(router.getStickState().active).toBe(false);
    expect(router.consumeSnapshot().jumpHeld).toBe(false);
  });
});

describe('SoundEngine', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fails gracefully when AudioContext is unavailable in Node', () => {
    const sound = new SoundEngine();

    expect(sound.isMuted()).toBe(false);
    sound.setMuted(true);
    expect(sound.isMuted()).toBe(true);
    sound.setMuted(false);
    expect(sound.isMuted()).toBe(false);

    expect(() => {
      sound.unlock();
      sound.playJump();
      sound.playDash();
      sound.playShield();
      sound.playShockwave();
      sound.playBonk();
      sound.playDeflect();
      sound.playAlarm();
      sound.playFinish();
      sound.dispose();
    }).not.toThrow();
  });

  it('unlocks, routes audio when AudioContext is running, and respects mute/dispose', () => {
    const resume = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockResolvedValue(undefined);
    const createOscillator = vi.fn(() => ({
      type: 'sine',
      frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }));
    const createGain = vi.fn(() => ({
      gain: { value: 1, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
    }));
    const createBiquadFilter = vi.fn(() => ({
      type: 'lowpass',
      frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      Q: { value: 1 },
      connect: vi.fn(),
    }));
    const createBuffer = vi.fn((_c: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    }));
    const createBufferSource = vi.fn(() => ({
      buffer: null,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }));

    const mockCtx = {
      state: 'suspended' as AudioContextState,
      currentTime: 0,
      sampleRate: 44100,
      destination: {},
      resume,
      close,
      createOscillator,
      createGain,
      createBiquadFilter,
      createBuffer,
      createBufferSource,
    };

    vi.stubGlobal(
      'AudioContext',
      vi.fn(function () {
        return mockCtx;
      }),
    );

    const sound = new SoundEngine();
    sound.unlock();
    expect(resume).toHaveBeenCalledTimes(1);

    // Suspended context should not schedule oscillators yet
    sound.playJump();
    expect(createOscillator).not.toHaveBeenCalled();

    // Once running, SFX synthesize audio nodes unless muted
    mockCtx.state = 'running';
    sound.playJump();
    sound.playDash();
    sound.playShield();
    sound.playShockwave();
    sound.playBonk();
    sound.playDeflect();
    sound.playAlarm();
    sound.playFinish();
    expect(createOscillator).toHaveBeenCalled();

    const oscCountBeforeMute = createOscillator.mock.calls.length;
    sound.setMuted(true);
    sound.playJump();
    expect(createOscillator.mock.calls.length).toBe(oscCountBeforeMute);

    sound.dispose();
    expect(close).toHaveBeenCalledTimes(1);
    sound.setMuted(false);
    sound.playJump();
    expect(createOscillator.mock.calls.length).toBe(oscCountBeforeMute);
  });
});
