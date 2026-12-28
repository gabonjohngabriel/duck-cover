import type { Vec3 } from './world';

export interface DebrisItem {
  active: boolean;
  kind: 'tile' | 'chair' | 'cone' | 'debris';
  pos: Vec3;
  vel: Vec3;
  rot: Vec3;
  rotVel: Vec3;
  radius: number;
  life: number;
  isHazard: boolean;
}

const DEBRIS_GRAVITY = 28;
const FLOOR_RESTITUTION = 0.35;
const FLOOR_DAMPING = 4.0;

export class DebrisPool {
  readonly items: DebrisItem[];
  private readonly spawnSeq: number[];
  private nextSeq = 1;

  constructor(capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError('DebrisPool capacity must be a positive integer');
    }
    this.items = new Array<DebrisItem>(capacity);
    this.spawnSeq = new Array<number>(capacity).fill(0);

    for (let i = 0; i < capacity; i += 1) {
      this.items[i] = {
        active: false,
        kind: 'debris',
        pos: { x: 0, y: 0, z: 0 },
        vel: { x: 0, y: 0, z: 0 },
        rot: { x: 0, y: 0, z: 0 },
        rotVel: { x: 0, y: 0, z: 0 },
        radius: 0.25,
        life: 0,
        isHazard: false,
      };
    }
  }

  spawn(opts: Omit<DebrisItem, 'active'>): DebrisItem {
    let targetIdx = -1;

    // Prefer first inactive slot
    for (let i = 0; i < this.items.length; i += 1) {
      const candidate = this.items[i];
      if (candidate && !candidate.active) {
        targetIdx = i;
        break;
      }
    }

    // If full, recycle the oldest active slot
    if (targetIdx === -1) {
      let oldestSeq = Infinity;
      targetIdx = 0;
      for (let i = 0; i < this.spawnSeq.length; i += 1) {
        const seq = this.spawnSeq[i] ?? Infinity;
        if (seq < oldestSeq) {
          oldestSeq = seq;
          targetIdx = i;
        }
      }
    }

    const slot = this.items[targetIdx]!;
    slot.active = true;
    slot.kind = opts.kind;
    slot.pos.x = opts.pos.x;
    slot.pos.y = opts.pos.y;
    slot.pos.z = opts.pos.z;
    slot.vel.x = opts.vel.x;
    slot.vel.y = opts.vel.y;
    slot.vel.z = opts.vel.z;
    slot.rot.x = opts.rot.x;
    slot.rot.y = opts.rot.y;
    slot.rot.z = opts.rot.z;
    slot.rotVel.x = opts.rotVel.x;
    slot.rotVel.y = opts.rotVel.y;
    slot.rotVel.z = opts.rotVel.z;
    slot.radius = opts.radius;
    slot.life = opts.life;
    slot.isHazard = opts.isHazard;

    this.spawnSeq[targetIdx] = this.nextSeq;
    this.nextSeq += 1;

    return slot;
  }

  step(dt: number, floorY: number): void {
    if (!Number.isFinite(dt) || dt <= 0) {
      return;
    }

    const floorDamp = Math.max(0, 1 - FLOOR_DAMPING * dt);

    for (const item of this.items) {
      if (!item.active) {
        continue;
      }

      item.life -= dt;
      if (item.life <= 0) {
        item.active = false;
        continue;
      }

      item.vel.y -= DEBRIS_GRAVITY * dt;

      item.pos.x += item.vel.x * dt;
      item.pos.y += item.vel.y * dt;
      item.pos.z += item.vel.z * dt;

      item.rot.x += item.rotVel.x * dt;
      item.rot.y += item.rotVel.y * dt;
      item.rot.z += item.rotVel.z * dt;

      const minY = floorY + item.radius;
      if (item.pos.y < minY) {
        item.pos.y = minY;
        if (item.vel.y < 0) {
          item.vel.y = -item.vel.y * FLOOR_RESTITUTION;
          if (Math.abs(item.vel.y) < 0.4) {
            item.vel.y = 0;
          }
        }
        item.vel.x *= floorDamp;
        item.vel.z *= floorDamp;
        item.rotVel.x *= floorDamp;
        item.rotVel.y *= floorDamp;
        item.rotVel.z *= floorDamp;
      }
    }
  }

  clearWithinRadius(center: Vec3, radius: number): number {
    const rSq = radius * radius;
    let cleared = 0;

    for (const item of this.items) {
      if (!item.active) {
        continue;
      }
      const dx = item.pos.x - center.x;
      const dy = item.pos.y - center.y;
      const dz = item.pos.z - center.z;
      if (dx * dx + dy * dy + dz * dz <= rSq) {
        item.active = false;
        cleared += 1;
      }
    }

    return cleared;
  }

  applyShockwave(center: Vec3, radius: number, strength: number): number {
    if (radius <= 0) {
      return 0;
    }

    const rSq = radius * radius;
    let affected = 0;

    for (const item of this.items) {
      if (!item.active) {
        continue;
      }
      const dx = item.pos.x - center.x;
      const dy = item.pos.y - center.y;
      const dz = item.pos.z - center.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq > rSq) {
        continue;
      }

      const dist = Math.sqrt(distSq);
      const falloff = 0.35 + 0.65 * (1 - dist / radius);
      const impulse = strength * falloff;

      const horizDist = Math.hypot(dx, dz);
      const nx = horizDist > 1e-4 ? dx / horizDist : 0;
      const nz = horizDist > 1e-4 ? dz / horizDist : -1;

      item.isHazard = false;

      item.vel.x += nx * impulse;
      item.vel.z += nz * impulse;
      item.vel.y = Math.max(item.vel.y, 0) + Math.max(2.0, impulse * 0.75);

      item.rotVel.x += nz * impulse * 0.8;
      item.rotVel.z -= nx * impulse * 0.8;

      affected += 1;
    }

    return affected;
  }

  activeCount(): number {
    let count = 0;
    for (const item of this.items) {
      if (item.active) {
        count += 1;
      }
    }
    return count;
  }
}
