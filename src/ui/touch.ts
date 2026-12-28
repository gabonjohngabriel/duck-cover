import type { AbilityId } from '../game/abilities';

export type TouchButtonRole = 'jump' | AbilityId;

export interface StickVisualState {
  active: boolean;
  originX: number;
  originY: number;
  dx: number;
  dy: number;
  steerX: number;
  throttleY: number;
}

export interface InputSnapshot {
  steerX: number;
  throttleY: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  abilityQueue: AbilityId[];
  respawnPressed: boolean;
}

export interface TouchRouterOptions {
  maxRadiusPx?: number;
  deadzonePx?: number;
  leftZoneFraction?: number;
}

const KEY_ABILITY_MAP: Record<string, AbilityId> = {
  KeyJ: 'dash',
  ShiftLeft: 'dash',
  ShiftRight: 'dash',
  Digit1: 'dash',
  KeyK: 'shield',
  KeyE: 'shield',
  Digit2: 'shield',
  KeyL: 'shockwave',
  KeyF: 'shockwave',
  Digit3: 'shockwave',
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function createInactiveStick(): StickVisualState {
  return {
    active: false,
    originX: 0,
    originY: 0,
    dx: 0,
    dy: 0,
    steerX: 0,
    throttleY: 0,
  };
}

/**
 * Pure multi-touch floating thumbstick + button + desktop keyboard input router.
 * Zero DOM dependencies inside the class so unit tests run directly in Node.
 */
export class TouchRouter {
  private readonly maxRadiusPx: number;
  private readonly deadzonePx: number;
  private readonly leftZoneFraction: number;

  private stickPointerId: number | null = null;
  private stick: StickVisualState = createInactiveStick();

  private readonly jumpPointers = new Set<number>();
  private readonly buttonPointers = new Map<number, TouchButtonRole>();
  private readonly heldKeys = new Set<string>();

  private jumpPressed = false;
  private respawnPressed = false;
  private abilityQueue: AbilityId[] = [];

  constructor(opts?: TouchRouterOptions) {
    this.maxRadiusPx = opts?.maxRadiusPx ?? 56;
    this.deadzonePx = opts?.deadzonePx ?? 6;
    this.leftZoneFraction = opts?.leftZoneFraction ?? 0.45;
  }

  pointerDown(
    id: number,
    x: number,
    y: number,
    viewportW: number,
    targetRole?: TouchButtonRole,
  ): void {
    if (targetRole !== undefined) {
      if (targetRole === 'jump') {
        if (!this.jumpPointers.has(id)) {
          this.jumpPointers.add(id);
          this.jumpPressed = true;
        }
        this.buttonPointers.set(id, targetRole);
        return;
      }

      if (!this.buttonPointers.has(id)) {
        this.buttonPointers.set(id, targetRole);
        this.abilityQueue.push(targetRole);
      }
      return;
    }

    if (this.stickPointerId !== null) {
      return;
    }

    if (viewportW > 0 && x >= 0 && x <= viewportW * this.leftZoneFraction) {
      this.stickPointerId = id;
      this.stick = {
        active: true,
        originX: x,
        originY: y,
        dx: 0,
        dy: 0,
        steerX: 0,
        throttleY: 0,
      };
    }
  }

  pointerMove(id: number, x: number, y: number): void {
    if (id !== this.stickPointerId || !this.stick.active) {
      return;
    }

    const rawDx = x - this.stick.originX;
    const rawDy = y - this.stick.originY;
    const dist = Math.hypot(rawDx, rawDy);

    if (dist === 0) {
      this.stick.dx = 0;
      this.stick.dy = 0;
      this.stick.steerX = 0;
      this.stick.throttleY = 0;
      return;
    }

    const clampedDist = Math.min(dist, this.maxRadiusPx);
    const nx = rawDx / dist;
    const ny = rawDy / dist;

    this.stick.dx = nx * clampedDist;
    this.stick.dy = ny * clampedDist;

    if (dist <= this.deadzonePx) {
      this.stick.steerX = 0;
      this.stick.throttleY = 0;
      return;
    }

    const effectiveSpan = Math.max(1e-6, this.maxRadiusPx - this.deadzonePx);
    const mag = Math.min(1, (clampedDist - this.deadzonePx) / effectiveSpan);
    const steerX = nx * mag;
    // Screen Y grows downward; dragging up yields positive forward throttle.
    const throttleY = -ny * mag;
    this.stick.steerX = steerX === 0 ? 0 : steerX;
    this.stick.throttleY = throttleY === 0 ? 0 : throttleY;
  }

  pointerUp(id: number): void {
    if (id === this.stickPointerId) {
      this.stickPointerId = null;
      this.stick = createInactiveStick();
    }
    this.jumpPointers.delete(id);
    this.buttonPointers.delete(id);
  }

  setKey(code: string, down: boolean): void {
    const wasDown = this.heldKeys.has(code);
    if (down) {
      this.heldKeys.add(code);
    } else {
      this.heldKeys.delete(code);
    }

    if (!down || wasDown) {
      return;
    }

    if (code === 'Space') {
      this.jumpPressed = true;
      return;
    }

    if (code === 'KeyR') {
      this.respawnPressed = true;
      return;
    }

    const ability = KEY_ABILITY_MAP[code];
    if (ability !== undefined) {
      this.abilityQueue.push(ability);
    }
  }

  reset(): void {
    this.stickPointerId = null;
    this.stick = createInactiveStick();
    this.jumpPointers.clear();
    this.buttonPointers.clear();
    this.heldKeys.clear();
    this.jumpPressed = false;
    this.respawnPressed = false;
    this.abilityQueue = [];
  }

  getStickState(): StickVisualState {
    return { ...this.stick };
  }

  consumeSnapshot(): InputSnapshot {
    const right = this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight') ? 1 : 0;
    const left = this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft') ? 1 : 0;
    const up = this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp') ? 1 : 0;
    const down = this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown') ? 1 : 0;

    const steerX = clamp(this.stick.steerX + (right - left), -1, 1);
    const throttleY = clamp(this.stick.throttleY + (up - down), -1, 1);
    const jumpHeld = this.jumpPointers.size > 0 || this.heldKeys.has('Space');

    const snapshot: InputSnapshot = {
      steerX,
      throttleY,
      jumpPressed: this.jumpPressed,
      jumpHeld,
      abilityQueue: this.abilityQueue.slice(),
      respawnPressed: this.respawnPressed,
    };

    this.jumpPressed = false;
    this.respawnPressed = false;
    this.abilityQueue.length = 0;

    return snapshot;
  }
}

const PREVENT_DEFAULT_KEYS = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

function tryCapturePointer(el: HTMLElement, pointerId: number): void {
  try {
    el.setPointerCapture?.(pointerId);
  } catch {
    // Ignore synthetic/detached pointer capture errors.
  }
}

/**
 * Binds DOM pointer and keyboard listeners to a TouchRouter instance.
 * Returns a teardown function that detaches all listeners and resets the router.
 */
export function attachInputListeners(
  surface: HTMLElement,
  buttonMap: Partial<Record<TouchButtonRole, HTMLElement>>,
  router: TouchRouter,
  onFirstGesture?: () => void,
): () => void {
  const doc = surface.ownerDocument;
  const win = doc?.defaultView ?? (typeof window !== 'undefined' ? window : null);

  let gestureFired = false;
  const notifyGesture = (): void => {
    if (!gestureFired) {
      gestureFired = true;
      onFirstGesture?.();
    }
  };

  const getViewportWidth = (): number => {
    return win?.innerWidth || surface.clientWidth || 1;
  };

  const buttonElements = new Set<HTMLElement>();
  for (const el of Object.values(buttonMap)) {
    if (el) {
      buttonElements.add(el);
    }
  }

  const isInsideButton = (target: EventTarget | null): boolean => {
    if (!target) {
      return false;
    }
    for (const el of buttonElements) {
      if (el === target) {
        return true;
      }
      if (typeof Node !== 'undefined' && target instanceof Node && el.contains(target)) {
        return true;
      }
    }
    return false;
  };

  const cleanups: Array<() => void> = [];

  const onSurfacePointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }
    if (isInsideButton(e.target)) {
      return;
    }
    e.preventDefault();
    notifyGesture();
    tryCapturePointer(surface, e.pointerId);
    router.pointerDown(e.pointerId, e.clientX, e.clientY, getViewportWidth());
  };

  surface.addEventListener('pointerdown', onSurfacePointerDown);
  cleanups.push(() => surface.removeEventListener('pointerdown', onSurfacePointerDown));

  const roles: TouchButtonRole[] = ['jump', 'dash', 'shield', 'shockwave'];
  for (const role of roles) {
    const el = buttonMap[role];
    if (!el) {
      continue;
    }

    const onBtnPointerDown = (e: PointerEvent): void => {
      if (e.pointerType === 'mouse' && e.button !== 0) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      notifyGesture();
      tryCapturePointer(el, e.pointerId);
      router.pointerDown(e.pointerId, e.clientX, e.clientY, getViewportWidth(), role);
    };

    const onBtnPointerUp = (e: PointerEvent): void => {
      e.preventDefault();
      router.pointerUp(e.pointerId);
    };

    el.addEventListener('pointerdown', onBtnPointerDown);
    el.addEventListener('pointerup', onBtnPointerUp);
    el.addEventListener('pointercancel', onBtnPointerUp);

    cleanups.push(() => {
      el.removeEventListener('pointerdown', onBtnPointerDown);
      el.removeEventListener('pointerup', onBtnPointerUp);
      el.removeEventListener('pointercancel', onBtnPointerUp);
    });
  }

  const moveTarget: EventTarget = win ?? surface;
  const onPointerMove = (e: Event): void => {
    const pe = e as PointerEvent;
    router.pointerMove(pe.pointerId, pe.clientX, pe.clientY);
  };
  const onPointerUp = (e: Event): void => {
    const pe = e as PointerEvent;
    router.pointerUp(pe.pointerId);
  };

  moveTarget.addEventListener('pointermove', onPointerMove);
  moveTarget.addEventListener('pointerup', onPointerUp);
  moveTarget.addEventListener('pointercancel', onPointerUp);
  cleanups.push(() => {
    moveTarget.removeEventListener('pointermove', onPointerMove);
    moveTarget.removeEventListener('pointerup', onPointerUp);
    moveTarget.removeEventListener('pointercancel', onPointerUp);
  });

  if (win) {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (PREVENT_DEFAULT_KEYS.has(e.code)) {
        e.preventDefault();
      }
      notifyGesture();
      router.setKey(e.code, true);
    };

    const onKeyUp = (e: KeyboardEvent): void => {
      router.setKey(e.code, false);
    };

    const onBlur = (): void => {
      router.reset();
    };

    win.addEventListener('keydown', onKeyDown);
    win.addEventListener('keyup', onKeyUp);
    win.addEventListener('blur', onBlur);

    cleanups.push(() => {
      win.removeEventListener('keydown', onKeyDown);
      win.removeEventListener('keyup', onKeyUp);
      win.removeEventListener('blur', onBlur);
    });
  }

  if (doc) {
    const onVisibilityChange = (): void => {
      if (doc.visibilityState === 'hidden') {
        router.reset();
      }
    };
    doc.addEventListener('visibilitychange', onVisibilityChange);
    cleanups.push(() => doc.removeEventListener('visibilitychange', onVisibilityChange));
  }

  return () => {
    for (const fn of cleanups) {
      fn();
    }
    router.reset();
  };
}
