import type { BoxCollider, PhysicsWorld, Vec3 } from './world';

export interface MoveInput {
  steerX: number;
  throttleY: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
}

export interface PlayerConfig {
  radius: number;
  height: number;
  cruiseSpeed: number;
  boostBonus: number;
  brakePenalty: number;
  lateralSpeed: number;
  jumpVelocity: number;
  gravity: number;
  fallGravity: number;
  coyoteSec: number;
  jumpBufferSec: number;
}

export const DEFAULT_PLAYER_CONFIG: PlayerConfig = {
  radius: 0.4,
  height: 1.65,
  cruiseSpeed: 8.5,
  boostBonus: 2.0,
  brakePenalty: 3.0,
  lateralSpeed: 6.5,
  jumpVelocity: 11.5,
  gravity: 28,
  fallGravity: 34,
  coyoteSec: 0.11,
  jumpBufferSec: 0.12,
};

export interface PlayerState {
  position: Vec3;
  velocity: Vec3;
  grounded: boolean;
  slippery: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  dashActive: boolean;
  fellIntoVoid: boolean;
  facingYaw: number;
}

export interface StepResult {
  jumped: boolean;
  landed: boolean;
  bonkReason: 'void' | null;
}

export function createPlayerState(spawn: Vec3, facingYaw = 0): PlayerState {
  return {
    position: { x: spawn.x, y: spawn.y, z: spawn.z },
    velocity: { x: 0, y: 0, z: 0 },
    grounded: false,
    slippery: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    dashActive: false,
    fellIntoVoid: false,
    facingYaw,
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function moveToward(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) {
    return target;
  }
  return current + Math.sign(target - current) * maxDelta;
}

function overlapsXZ(pos: Vec3, radius: number, c: BoxCollider): boolean {
  return (
    pos.x + radius > c.center.x - c.half.x &&
    pos.x - radius < c.center.x + c.half.x &&
    pos.z + radius > c.center.z - c.half.z &&
    pos.z - radius < c.center.z + c.half.z
  );
}

function getColliderTopY(c: BoxCollider, x: number): number {
  const baseTop = c.center.y + c.half.y;
  if (c.kind === 'tilt' && c.tiltZ !== undefined && c.tiltZ !== 0) {
    const dx = clamp(x - c.center.x, -c.half.x, c.half.x);
    return baseTop + dx * Math.tan(c.tiltZ);
  }
  return baseTop;
}

function findSupportingCollider(
  pos: Vec3,
  radius: number,
  colliders: readonly BoxCollider[],
): BoxCollider | null {
  let best: BoxCollider | null = null;
  let bestDist = Infinity;

  for (const c of colliders) {
    if (!overlapsXZ(pos, radius, c)) {
      continue;
    }
    const topY = getColliderTopY(c, pos.x);
    const dist = Math.abs(pos.y - topY);
    if (dist <= 0.15 && dist < bestDist) {
      bestDist = dist;
      best = c;
    }
  }

  return best;
}

export function stepPlayer(
  player: PlayerState,
  world: PhysicsWorld,
  input: MoveInput,
  dt: number,
  cfg: PlayerConfig = DEFAULT_PLAYER_CONFIG,
): StepResult {
  let jumped = false;
  let landed = false;
  let bonkReason: 'void' | null = null;

  if (!Number.isFinite(dt) || dt <= 0) {
    return { jumped, landed, bonkReason };
  }

  const wasGrounded = player.grounded;
  const prevY = player.position.y;

  // Inherit moving/tilting platform velocity while standing on it
  if (wasGrounded) {
    const support = findSupportingCollider(player.position, cfg.radius, world.colliders);
    if (support?.velocity) {
      player.position.x += support.velocity.x * dt;
      player.position.y += support.velocity.y * dt;
      player.position.z += support.velocity.z * dt;
    }
  }

  // Update jump buffer timer
  if (input.jumpPressed) {
    player.jumpBufferTimer = cfg.jumpBufferSec;
  } else {
    player.jumpBufferTimer = Math.max(0, player.jumpBufferTimer - dt);
  }

  // Check grounded or coyote jump before decrementing coyote timer for this airborne step
  const canJumpNow = player.grounded || player.coyoteTimer > 1e-9;
  if (player.jumpBufferTimer > 0 && canJumpNow) {
    player.velocity.y = cfg.jumpVelocity;
    player.grounded = false;
    player.coyoteTimer = 0;
    player.jumpBufferTimer = 0;
    jumped = true;
  } else if (!player.grounded) {
    player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
  }

  // Compute forward (-Z) and lateral (X) target velocities
  const throttle = clamp(input.throttleY, -1, 1);
  const steer = clamp(input.steerX, -1, 1);
  const targetForwardSpeed =
    throttle >= 0
      ? cfg.cruiseSpeed + throttle * cfg.boostBonus
      : cfg.cruiseSpeed + throttle * cfg.brakePenalty;
  const targetVz = -targetForwardSpeed;
  const targetVx = steer * cfg.lateralSpeed;

  const forwardAccel = player.slippery ? 12 : 45;
  const lateralAccel = player.slippery ? 8 : 45;

  player.velocity.z = moveToward(player.velocity.z, targetVz, forwardAccel * dt);
  player.velocity.x = moveToward(player.velocity.x, targetVx, lateralAccel * dt);

  // Gravity (snappier fall gravity when descending or releasing jump early)
  const useFallGravity = player.velocity.y <= 0 || !input.jumpHeld;
  const g = useFallGravity ? cfg.fallGravity : cfg.gravity;
  player.velocity.y -= g * dt;

  // Integrate position
  player.position.x += player.velocity.x * dt;
  player.position.z += player.velocity.z * dt;
  player.position.y += player.velocity.y * dt;

  // 1. Resolve vertical floor landing and ceiling contact first
  player.grounded = false;
  player.slippery = false;

  let bestFloor: BoxCollider | null = null;
  let bestFloorTopY = -Infinity;

  for (const c of world.colliders) {
    if (!overlapsXZ(player.position, cfg.radius, c)) {
      continue;
    }

    const topY = getColliderTopY(c, player.position.x);
    const bottomY = c.center.y - c.half.y;

    if (player.velocity.y <= 0) {
      const stepTolerance = c.kind === 'tilt' ? 0.35 : 0.2;
      const snapTolerance = wasGrounded && !jumped ? 0.25 : 0.001;
      if (prevY >= topY - stepTolerance && player.position.y <= topY + snapTolerance) {
        if (topY > bestFloorTopY) {
          bestFloorTopY = topY;
          bestFloor = c;
        }
      }
    } else if (prevY + cfg.height <= bottomY + 0.1 && player.position.y + cfg.height > bottomY) {
      player.position.y = bottomY - cfg.height;
      player.velocity.y = 0;
    }
  }

  if (bestFloor !== null) {
    player.position.y = bestFloorTopY;
    player.velocity.y = 0;
    player.grounded = true;
    player.slippery = bestFloor.kind === 'slip';
    player.coyoteTimer = cfg.coyoteSec;

    if (!wasGrounded) {
      landed = true;
    }

    // Trigger buffered jump immediately on landing frame
    if (player.jumpBufferTimer > 0) {
      player.velocity.y = cfg.jumpVelocity;
      player.grounded = false;
      player.coyoteTimer = 0;
      player.jumpBufferTimer = 0;
      jumped = true;
    }
  }

  // 2. Resolve horizontal push-out against side walls/obstacles
  for (const c of world.colliders) {
    const topY = getColliderTopY(c, player.position.x);
    const bottomY = c.center.y - c.half.y;

    // Skip colliders we are standing on top of or completely above/below
    if (player.position.y >= topY - 0.05 || player.position.y + cfg.height <= bottomY + 0.05) {
      continue;
    }

    const overlapX = c.half.x + cfg.radius - Math.abs(player.position.x - c.center.x);
    const overlapZ = c.half.z + cfg.radius - Math.abs(player.position.z - c.center.z);

    if (overlapX > 0 && overlapZ > 0) {
      if (overlapX <= overlapZ) {
        const sign = player.position.x >= c.center.x ? 1 : -1;
        player.position.x += sign * overlapX;
        if ((sign > 0 && player.velocity.x < 0) || (sign < 0 && player.velocity.x > 0)) {
          player.velocity.x = 0;
        }
      } else {
        const sign = player.position.z >= c.center.z ? 1 : -1;
        player.position.z += sign * overlapZ;
        if ((sign > 0 && player.velocity.z < 0) || (sign < 0 && player.velocity.z > 0)) {
          player.velocity.z = 0;
        }
      }
    }
  }

  // Update visual facing yaw slightly toward movement direction
  if (Math.abs(player.velocity.z) > 0.01 || Math.abs(player.velocity.x) > 0.01) {
    player.facingYaw = Math.atan2(-player.velocity.x, Math.max(0.1, -player.velocity.z));
  }

  // Void fall check
  if (player.position.y < world.voidY) {
    player.fellIntoVoid = true;
    bonkReason = 'void';
  }

  return { jumped, landed, bonkReason };
}
