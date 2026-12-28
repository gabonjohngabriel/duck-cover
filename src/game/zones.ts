import type { ZoneId } from '../core/assets';
import type { Vec3 } from '../physics/world';

export interface ZoneMeta {
  id: ZoneId;
  title: string;
  hudTag: string;
  swapHeadline: string;
  lengthM: number;
  envPath: string;
  modelPath: string;
  fogColor: number;
  fogDensity: number;
  ambientColor: number;
  keyLightColor: number;
  keyLightIntensity: number;
  hasMirrorFloor: boolean;
  spawn: Vec3;
}

export const ZONES: Record<ZoneId, ZoneMeta> = {
  1: {
    id: 1,
    title: 'BPO Office',
    hudTag: 'ZONE 1 · BPO OFFICE',
    swapHeadline: 'SHIFT STARTS: BPO OFFICE!',
    lengthM: 180,
    envPath: '/assets/env/z1_bpo.hdr',
    modelPath: '/assets/models/z1_bpo.glb',
    fogColor: 0x1b2432,
    fogDensity: 0.012,
    ambientColor: 0x9fb4cc,
    keyLightColor: 0xfff1d6,
    keyLightIntensity: 2.2,
    hasMirrorFloor: false,
    spawn: { x: 0, y: 0, z: 0 },
  },
  2: {
    id: 2,
    title: 'Pinoy Mall / Food Court',
    hudTag: 'ZONE 2 · FOOD COURT',
    swapHeadline: 'NEXT: FOOD COURT!',
    lengthM: 200,
    envPath: '/assets/env/z2_mall.hdr',
    modelPath: '/assets/models/z2_mall.glb',
    fogColor: 0x262030,
    fogDensity: 0.01,
    ambientColor: 0xc2b8d6,
    keyLightColor: 0xffe4c4,
    keyLightIntensity: 2.5,
    hasMirrorFloor: true,
    spawn: { x: 0, y: 0, z: 0 },
  },
  3: {
    id: 3,
    title: 'Rooftop / Skybridge Exit',
    hudTag: 'ZONE 3 · SKYBRIDGE',
    swapHeadline: 'NEXT: ROOFTOP EXIT!',
    lengthM: 180,
    envPath: '/assets/env/z3_rooftop.hdr',
    modelPath: '/assets/models/z3_rooftop.glb',
    fogColor: 0x3b2636,
    fogDensity: 0.008,
    ambientColor: 0xd9a78b,
    keyLightColor: 0xffb36b,
    keyLightIntensity: 2.8,
    hasMirrorFloor: false,
    spawn: { x: 0, y: 0, z: 0 },
  },
};
