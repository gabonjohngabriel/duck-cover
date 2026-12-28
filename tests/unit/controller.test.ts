import { describe, expect, it } from 'vitest';
import {
  createPlayerState,
  DEFAULT_PLAYER_CONFIG,
  stepPlayer,
  type MoveInput,
} from '../../src/physics/controller';
import { PhysicsWorld } from '../../src/physics/world';

const FIXED_DT = 1 / 60;

function neutralInput(overrides: Partial<MoveInput> = {}): MoveInput {
  return {
    steerX: 0,
    throttleY: 0,
    jumpPressed: false,
    jumpHeld: false,
    ...overrides,
  };
}

function createFloorWorld(lengthZ = 200): PhysicsWorld {
  const world = new PhysicsWorld();
  world.colliders.push({
    id: 'floor',
    center: { x: 0, y: -0.5, z: -lengthZ / 2 + 5 },
    half: { x: 6, y: 0.5, z: lengthZ / 2 },
    kind: 'solid',
  });
  return world;
}

describe('Arcade Player Controller', () => {
  it('auto-sprints forward along -Z at 8.5 m/s with neutral input', () => {
    const world = createFloorWorld();
    const player = createPlayerState({ x: 0, y: 0, z: 0 });

    for (let i = 0; i < 60; i += 1) {
      stepPlayer(player, world, neutralInput(), FIXED_DT);
    }

    expect(player.grounded).toBe(true);
    expect(player.velocity.z).toBeCloseTo(-DEFAULT_PLAYER_CONFIG.cruiseSpeed, 2);
    expect(player.velocity.z).toBeCloseTo(-8.5, 2);
    expect(player.position.z).toBeLessThan(-7.0);
  });

  it('reaches 10.5 m/s (-Z) with throttleY: 1 and slows to 5.5 m/s (-Z) with throttleY: -1', () => {
    const world = createFloorWorld();
    const player = createPlayerState({ x: 0, y: 0, z: 0 });

    for (let i = 0; i < 60; i += 1) {
      stepPlayer(player, world, neutralInput({ throttleY: 1 }), FIXED_DT);
    }
    expect(player.velocity.z).toBeCloseTo(-10.5, 2);

    for (let i = 0; i < 60; i += 1) {
      stepPlayer(player, world, neutralInput({ throttleY: -1 }), FIXED_DT);
    }
    expect(player.velocity.z).toBeCloseTo(-5.5, 2);
  });

  it('allows jumping within 0.11s coyote time after stepping off an edge, and denies after 0.12s', () => {
    // Platform ends at z = -2.0
    const makeEdgeWorld = () => {
      const world = new PhysicsWorld();
      world.colliders.push({
        id: 'ledge',
        center: { x: 0, y: -0.5, z: 0 },
        half: { x: 4, y: 0.5, z: 2 },
        kind: 'solid',
      });
      return world;
    };

    const runOffEdgeAndJumpAfter = (delaySec: number) => {
      const world = makeEdgeWorld();
      const player = createPlayerState({ x: 0, y: 0, z: 0 });
      // Ground the player on the ledge first
      for (let i = 0; i < 10; i += 1) {
        stepPlayer(player, world, neutralInput(), FIXED_DT);
      }
      expect(player.grounded).toBe(true);

      // Step until player leaves the ledge
      let safety = 0;
      while (player.grounded && safety < 120) {
        stepPlayer(player, world, neutralInput(), FIXED_DT);
        safety += 1;
      }
      expect(player.grounded).toBe(false);

      // Wait delaySec in 0.01s increments (exact decimal steps)
      const stepDt = 0.01;
      const waitSteps = Math.round(delaySec / stepDt);
      for (let i = 0; i < waitSteps; i += 1) {
        stepPlayer(player, world, neutralInput(), stepDt);
      }

      return stepPlayer(
        player,
        world,
        neutralInput({ jumpPressed: true, jumpHeld: true }),
        stepDt,
      );
    };

    // Within coyote window (0.10s elapsed before jump frame at 0.11s)
    const within = runOffEdgeAndJumpAfter(0.10);
    expect(within.jumped).toBe(true);

    // Past coyote window (0.12s elapsed)
    const expired = runOffEdgeAndJumpAfter(0.12);
    expect(expired.jumped).toBe(false);
  });

  it('triggers buffered jump on the landing frame when pressed 0.10s before landing', () => {
    const world = createFloorWorld();
    // Start above floor so falling takes ~0.10s
    // Distance fallen in 0.10s with fallGravity=34 from v0=0 is 0.5 * 34 * 0.01 = 0.17m
    const player = createPlayerState({ x: 0, y: 0.17, z: 0 });
    const stepDt = 0.01;

    // Press jump while airborne ~0.10s before touching ground
    let result = stepPlayer(
      player,
      world,
      neutralInput({ jumpPressed: true, jumpHeld: true }),
      stepDt,
    );
    expect(result.jumped).toBe(false);
    expect(result.landed).toBe(false);

    let landedAndJumped = false;
    for (let i = 0; i < 15; i += 1) {
      result = stepPlayer(player, world, neutralInput({ jumpHeld: true }), stepDt);
      if (result.landed) {
        landedAndJumped = result.jumped;
        break;
      }
    }

    expect(landedAndJumped).toBe(true);
    expect(player.velocity.y).toBeCloseTo(DEFAULT_PLAYER_CONFIG.jumpVelocity, 2);
  });

  it('slides smoothly along -Z when brushing a side solid wall without bonking', () => {
    const world = createFloorWorld();
    // Right-side wall at x = 1.5 (inner face at x = 1.0)
    world.colliders.push({
      id: 'right-wall',
      center: { x: 1.5, y: 2, z: -20 },
      half: { x: 0.5, y: 2.5, z: 30 },
      kind: 'solid',
    });

    const player = createPlayerState({ x: 0.5, y: 0, z: 0 });
    const startZ = player.position.z;

    for (let i = 0; i < 60; i += 1) {
      const res = stepPlayer(player, world, neutralInput({ steerX: 1 }), FIXED_DT);
      expect(res.bonkReason).toBeNull();
    }

    // Clamped against inner wall face (1.0 - radius) while still sprinting along -Z
    expect(player.position.x).toBeLessThanOrEqual(1.0 - DEFAULT_PLAYER_CONFIG.radius + 1e-3);
    expect(player.position.z).toBeLessThan(startZ - 6.0);
    expect(player.velocity.z).toBeCloseTo(-DEFAULT_PLAYER_CONFIG.cruiseSpeed, 1);
  });

  it('inherits lateral velocity and tracks tilted surface height on a tilt collider', () => {
    const world = new PhysicsWorld();
    const tiltZ = 0.2;
    const platformVelX = 2.5;
    world.colliders.push({
      id: 'tilt-deck',
      center: { x: 0, y: -0.5, z: -20 },
      half: { x: 6, y: 0.5, z: 30 },
      kind: 'tilt',
      tiltZ,
      velocity: { x: platformVelX, y: 0, z: 0 },
    });

    const player = createPlayerState({ x: 0, y: 0, z: 0 });

    for (let i = 0; i < 30; i += 1) {
      stepPlayer(player, world, neutralInput(), FIXED_DT);
    }

    expect(player.grounded).toBe(true);
    // Player should have drifted in +X due to platform lateral velocity
    expect(player.position.x).toBeGreaterThan(1.0);
    // Surface height at player.position.x: center.y + half.y + dx * tan(tiltZ)
    const expectedY = -0.5 + 0.5 + player.position.x * Math.tan(tiltZ);
    expect(player.position.y).toBeCloseTo(expectedY, 2);
  });

  it('returns bonkReason "void" and sets fellIntoVoid when falling below world.voidY', () => {
    const world = new PhysicsWorld();
    world.voidY = -5;
    const player = createPlayerState({ x: 0, y: -4.5, z: 0 });

    let voidHit = false;
    for (let i = 0; i < 30; i += 1) {
      const res = stepPlayer(player, world, neutralInput(), FIXED_DT);
      if (res.bonkReason === 'void') {
        voidHit = true;
        break;
      }
    }

    expect(voidHit).toBe(true);
    expect(player.fellIntoVoid).toBe(true);
  });

  it('detects trigger volume overlaps via PhysicsWorld.overlapsTrigger', () => {
    const world = new PhysicsWorld();
    world.triggers.push({
      id: 'cp-1',
      center: { x: 0, y: 1, z: -10 },
      half: { x: 2, y: 1.5, z: 1 },
      kind: 'checkpoint',
      zone: 1,
    });

    expect(world.overlapsTrigger({ x: 0, y: 0, z: 0 }, 0.4, 1.65)).toBeNull();
    const hit = world.overlapsTrigger({ x: 0, y: 0, z: -10 }, 0.4, 1.65);
    expect(hit?.id).toBe('cp-1');
    expect(hit?.kind).toBe('checkpoint');
  });
});
