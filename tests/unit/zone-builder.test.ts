import { describe, expect, it } from 'vitest';
import { ZONES } from '../../src/game/zones';
import { PhysicsWorld } from '../../src/physics/world';
import { buildGreyboxZone, classifySceneNode } from '../../src/render/zone-builder';

describe('classifySceneNode', () => {
  it('classifies all spec prefixes and exact names accurately', () => {
    expect(classifySceneNode('COL_BOX_desk1')).toEqual({ kind: 'col_box', id: 'desk1' });
    expect(classifySceneNode('COL_SLIP_spill')).toEqual({ kind: 'col_slip', id: 'spill' });
    expect(classifySceneNode('HAZARD_TILT_slab2')).toEqual({ kind: 'hazard_tilt', id: 'slab2' });
    expect(classifySceneNode('HAZARD_SPAWN_tileA')).toEqual({ kind: 'hazard_spawn', id: 'tileA' });
    expect(classifySceneNode('PROP_BLAST_chair3')).toEqual({ kind: 'prop_blast', id: 'chair3' });
    expect(classifySceneNode('CHECKPOINT_2')).toEqual({ kind: 'checkpoint', id: '2' });
    expect(classifySceneNode('ZONE_EXIT')).toEqual({ kind: 'zone_exit', id: 'ZONE_EXIT' });
    expect(classifySceneNode('FINISH_EXIT')).toEqual({ kind: 'finish_exit', id: 'FINISH_EXIT' });
    expect(classifySceneNode('SIGN_exit')).toEqual({ kind: 'sign', id: 'exit' });
    expect(classifySceneNode('MAT_MALL_MIRROR')).toEqual({ kind: 'mirror', id: 'MAT_MALL_MIRROR' });
    expect(classifySceneNode('BG_SKYLINE')).toEqual({ kind: 'skyline', id: 'BG_SKYLINE' });
    expect(classifySceneNode('Desk_01')).toEqual({ kind: 'visual', id: 'Desk_01' });
  });

  it('handles prefixed variants with suffixes for mirror, skyline, and exits', () => {
    expect(classifySceneNode('ZONE_EXIT_1').kind).toBe('zone_exit');
    expect(classifySceneNode('FINISH_EXIT_helipad').kind).toBe('finish_exit');
    expect(classifySceneNode('MAT_MALL_MIRROR_floor').kind).toBe('mirror');
    expect(classifySceneNode('BG_SKYLINE_makati').kind).toBe('skyline');
  });
});

describe('buildGreyboxZone', () => {
  it('populates physics colliders, triggers, blast props, and hazard spawns for Zone 1 (BPO Office)', () => {
    const world = new PhysicsWorld();
    const built = buildGreyboxZone(ZONES[1], world);

    expect(world.colliders.length).toBeGreaterThan(5);
    expect(world.triggers.some((t) => t.kind === 'zone_exit')).toBe(true);
    expect(world.triggers.some((t) => t.kind === 'checkpoint')).toBe(true);
    expect(world.triggers.some((t) => t.kind === 'finish_exit')).toBe(false);
    expect(world.blastProps.length).toBeGreaterThan(0);
    expect(built.hazardSpawns.length).toBeGreaterThan(0);
    expect(built.tiltMeshes.size).toBeGreaterThan(0);
    expect(built.propMeshes.size).toBe(world.blastProps.length);
    expect(built.mirrorQuad).toBeNull();
    expect(built.glowSprites.length).toBeGreaterThan(0);
    expect(built.root.children.length).toBeGreaterThan(0);

    expect(() => built.dispose()).not.toThrow();
  });

  it('populates Zone 2 (Pinoy Mall / Food Court) with mirrorQuad and slip colliders', () => {
    const world = new PhysicsWorld();
    const built = buildGreyboxZone(ZONES[2], world);

    expect(world.colliders.length).toBeGreaterThan(5);
    expect(world.colliders.some((c) => c.kind === 'slip')).toBe(true);
    expect(world.triggers.some((t) => t.kind === 'zone_exit')).toBe(true);
    expect(world.triggers.some((t) => t.kind === 'checkpoint')).toBe(true);
    expect(world.blastProps.length).toBeGreaterThan(0);
    expect(built.hazardSpawns.length).toBeGreaterThan(0);
    expect(built.mirrorQuad).not.toBeNull();
    expect(built.mirrorQuad?.name).toBe('MAT_MALL_MIRROR');

    expect(() => built.dispose()).not.toThrow();
  });

  it('populates Zone 3 (Rooftop / Skybridge) with finish_exit and no mirrorQuad', () => {
    const world = new PhysicsWorld();
    const built = buildGreyboxZone(ZONES[3], world);

    expect(world.colliders.length).toBeGreaterThan(5);
    expect(world.triggers.some((t) => t.kind === 'finish_exit')).toBe(true);
    expect(world.triggers.some((t) => t.kind === 'zone_exit')).toBe(false);
    expect(world.triggers.some((t) => t.kind === 'checkpoint')).toBe(true);
    expect(world.blastProps.length).toBeGreaterThan(0);
    expect(built.hazardSpawns.length).toBeGreaterThan(0);
    expect(built.mirrorQuad).toBeNull();

    expect(() => built.dispose()).not.toThrow();
  });

  it('resets prior world state cleanly when building a new zone', () => {
    const world = new PhysicsWorld();
    const z1 = buildGreyboxZone(ZONES[1], world);
    const z1ColliderCount = world.colliders.length;
    expect(z1ColliderCount).toBeGreaterThan(0);
    z1.dispose();

    const z3 = buildGreyboxZone(ZONES[3], world);
    expect(world.triggers.some((t) => t.kind === 'finish_exit')).toBe(true);
    expect(world.triggers.some((t) => t.kind === 'zone_exit')).toBe(false);
    z3.dispose();
  });
});
