import { describe, expect, it } from 'vitest';
import { computeDrillGrade } from '../../src/game/grade';
import type { RunSnapshot } from '../../src/game/state';

function makeSnapshot(overrides: Partial<RunSnapshot> = {}): RunSnapshot {
  return {
    phase: 'finish',
    zone: 3,
    elapsedSec: 70,
    bonks: 0,
    abilitiesUsed: 6,
    deflected: 2,
    propsBlasted: 8,
    lastBonkCause: null,
    quitEarly: false,
    ...overrides,
  };
}

describe('computeDrillGrade', () => {
  it('awards S for <= 75s with 0 bonks', () => {
    const res = computeDrillGrade(makeSnapshot({ elapsedSec: 75, bonks: 0 }));
    expect(res.letter).toBe('S');
    expect(res.headline.length).toBeGreaterThan(0);
    expect(res.verdict.length).toBeGreaterThan(0);
    expect(res.captionText).toContain('S');
  });

  it('awards A for solid fast runs with minor bonks', () => {
    const res = computeDrillGrade(makeSnapshot({ elapsedSec: 88, bonks: 1 }));
    expect(res.letter).toBe('A');
    expect(res.verdict.length).toBeGreaterThan(0);
    expect(res.captionText).toContain('A');
  });

  it('awards B for mid-pace runs with moderate bonks', () => {
    const res = computeDrillGrade(makeSnapshot({ elapsedSec: 110, bonks: 3 }));
    expect(res.letter).toBe('B');
    expect(res.verdict.length).toBeGreaterThan(0);
    expect(res.captionText).toContain('B');
  });

  it('awards C for slow or bumpy completions before BAGSAK! threshold', () => {
    const res = computeDrillGrade(makeSnapshot({ elapsedSec: 135, bonks: 5 }));
    expect(res.letter).toBe('C');
    expect(res.verdict.length).toBeGreaterThan(0);
    expect(res.captionText).toContain('C');
  });

  it('awards BAGSAK! when bonks >= 6, elapsedSec >= 150, or quitEarly is true', () => {
    const highBonks = computeDrillGrade(makeSnapshot({ elapsedSec: 70, bonks: 6 }));
    expect(highBonks.letter).toBe('BAGSAK!');
    expect(highBonks.captionText).toContain('BAGSAK!');

    const slowTime = computeDrillGrade(makeSnapshot({ elapsedSec: 150, bonks: 0 }));
    expect(slowTime.letter).toBe('BAGSAK!');

    const quitRun = computeDrillGrade(
      makeSnapshot({ zone: 1, elapsedSec: 18, bonks: 0, quitEarly: true }),
    );
    expect(quitRun.letter).toBe('BAGSAK!');
    expect(quitRun.verdict.length).toBeGreaterThan(0);
    expect(quitRun.stats.quitEarly).toBe(true);
  });
});
