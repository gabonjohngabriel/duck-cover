export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BoxCollider {
  id: string;
  center: Vec3;
  half: Vec3;
  kind: 'solid' | 'slip' | 'tilt';
  tiltZ?: number;
  velocity?: Vec3;
}

export interface TriggerVolume {
  id: string;
  center: Vec3;
  half: Vec3;
  kind: 'checkpoint' | 'zone_exit' | 'finish_exit';
  zone?: 1 | 2 | 3;
}

export interface BlastProp {
  id: string;
  position: Vec3;
  velocity: Vec3;
  rotVel: Vec3;
  radius: number;
  active: boolean;
  blasted: boolean;
}

export class PhysicsWorld {
  colliders: BoxCollider[] = [];
  triggers: TriggerVolume[] = [];
  blastProps: BlastProp[] = [];
  voidY: number;

  constructor(voidY = -12) {
    this.voidY = voidY;
  }

  reset(): void {
    this.colliders.length = 0;
    this.triggers.length = 0;
    this.blastProps.length = 0;
  }

  overlapsTrigger(pos: Vec3, radius: number, height: number): TriggerVolume | null {
    const minX = pos.x - radius;
    const maxX = pos.x + radius;
    const minY = pos.y;
    const maxY = pos.y + height;
    const minZ = pos.z - radius;
    const maxZ = pos.z + radius;

    for (const trigger of this.triggers) {
      const tMinX = trigger.center.x - trigger.half.x;
      const tMaxX = trigger.center.x + trigger.half.x;
      const tMinY = trigger.center.y - trigger.half.y;
      const tMaxY = trigger.center.y + trigger.half.y;
      const tMinZ = trigger.center.z - trigger.half.z;
      const tMaxZ = trigger.center.z + trigger.half.z;

      if (
        maxX >= tMinX &&
        minX <= tMaxX &&
        maxY >= tMinY &&
        minY <= tMaxY &&
        maxZ >= tMinZ &&
        minZ <= tMaxZ
      ) {
        return trigger;
      }
    }

    return null;
  }
}
