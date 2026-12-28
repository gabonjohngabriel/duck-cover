import { describe, expect, it } from 'vitest';
import { DebrisPool, type DebrisItem } from '../../src/physics/debris';

function makeDebrisOpts(
  overrides: Partial<Omit<DebrisItem, 'active'>> = {},
): Omit<DebrisItem, 'active'> {
  return {
    kind: 'debris',
    pos: { x: 0, y: 2, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    rot: { x: 0, y: 0, z: 0 },
    rotVel: { x: 0, y: 0, z: 0 },
    radius: 0.25,
    life: 10,
    isHazard: true,
    ...overrides,
  };
}

describe('DebrisPool', () => {
  it('strictly caps active count at capacity (48 High / 24 Low) and recycles the oldest slot', () => {
    for (const capacity of [48, 24]) {
      const pool = new DebrisPool(capacity);
      expect(pool.items).toHaveLength(capacity);
      expect(pool.activeCount()).toBe(0);

      const first = pool.spawn(makeDebrisOpts({ pos: { x: 1, y: 1, z: -1 } }));
      for (let i = 1; i < capacity; i += 1) {
        pool.spawn(makeDebrisOpts({ pos: { x: i + 1, y: 1, z: -i - 1 } }));
      }
      expect(pool.activeCount()).toBe(capacity);

      // Spawning one more must recycle the oldest slot (`first`) without exceeding capacity
      const recycled = pool.spawn(makeDebrisOpts({ pos: { x: 999, y: 5, z: -999 }, kind: 'chair' }));
      expect(pool.activeCount()).toBe(capacity);
      expect(recycled).toBe(first);
      expect(recycled.pos.x).toBe(999);
      expect(recycled.kind).toBe('chair');
    }
  });

  it('clearWithinRadius deactivates items inside spawn safe zone and returns cleared count', () => {
    const pool = new DebrisPool(24);
    const spawn = { x: 0, y: 0, z: -10 };

    // 3 inside 6m radius
    pool.spawn(makeDebrisOpts({ pos: { x: 0, y: 1, z: -10 } }));
    pool.spawn(makeDebrisOpts({ pos: { x: 3, y: 0, z: -12 } }));
    pool.spawn(makeDebrisOpts({ pos: { x: -4, y: 2, z: -10 } }));
    // 2 outside 6m radius
    const far1 = pool.spawn(makeDebrisOpts({ pos: { x: 0, y: 0, z: -20 } }));
    const far2 = pool.spawn(makeDebrisOpts({ pos: { x: 8, y: 0, z: -10 } }));

    expect(pool.activeCount()).toBe(5);
    const cleared = pool.clearWithinRadius(spawn, 6);

    expect(cleared).toBe(3);
    expect(pool.activeCount()).toBe(2);
    expect(far1.active).toBe(true);
    expect(far2.active).toBe(true);
  });

  it('applyShockwave launches items within 5m upward and outward while leaving distant items untouched', () => {
    const pool = new DebrisPool(24);
    const center = { x: 0, y: 0, z: -10 };

    const nearRight = pool.spawn(makeDebrisOpts({ pos: { x: 2, y: 0.5, z: -10 } }));
    const nearFront = pool.spawn(makeDebrisOpts({ pos: { x: 0, y: 0.5, z: -13 } }));
    const distant = pool.spawn(makeDebrisOpts({ pos: { x: 10, y: 0.5, z: -10 } }));

    const affected = pool.applyShockwave(center, 5, 12);

    expect(affected).toBe(2);
    expect(nearRight.vel.y).toBeGreaterThan(0);
    expect(nearRight.vel.x).toBeGreaterThan(0);
    expect(nearRight.isHazard).toBe(false);
    expect(nearFront.vel.y).toBeGreaterThan(0);
    expect(nearFront.vel.z).toBeLessThan(0);
    expect(nearFront.isHazard).toBe(false);

    // Distant item remains untouched
    expect(distant.vel).toEqual({ x: 0, y: 0, z: 0 });
    expect(distant.isHazard).toBe(true);
  });

  it('steps physics with gravity, floor bounce, and lifetime expiration', () => {
    const pool = new DebrisPool(8);
    const item = pool.spawn(
      makeDebrisOpts({
        pos: { x: 0, y: 0.5, z: 0 },
        vel: { x: 2, y: -5, z: 0 },
        radius: 0.25,
        life: 0.5,
      }),
    );

    // Step until it hits floorY = 0
    for (let i = 0; i < 10; i += 1) {
      pool.step(1 / 60, 0);
    }
    expect(item.pos.y).toBeGreaterThanOrEqual(item.radius);
    expect(item.active).toBe(true);

    // Step past lifetime
    for (let i = 0; i < 30; i += 1) {
      pool.step(1 / 60, 0);
    }
    expect(item.active).toBe(false);
    expect(pool.activeCount()).toBe(0);
  });
});
