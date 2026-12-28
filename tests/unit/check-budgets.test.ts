import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BUDGETS, checkDistBudgets } from '../../scripts/check-budgets.mjs';

const tempDirs: string[] = [];

function makeTempDist(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dcp-budgets-'));
  tempDirs.push(dir);
  return dir;
}

function writeFixtureFile(root: string, relPath: string, data: string | Uint8Array): void {
  const fullPath = join(root, relPath);
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, data);
}

function writeBaseIndex(
  root: string,
  jsContent: string | Uint8Array = 'console.log("hello");',
  cssContent: string | Uint8Array = 'body { margin: 0; }',
): void {
  writeFixtureFile(
    root,
    'index.html',
    `<!doctype html>
<html>
  <head>
    <script type="module" crossorigin src="/assets/index-entry.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-entry.css">
  </head>
  <body></body>
</html>
`,
  );
  writeFixtureFile(root, 'assets/index-entry.js', jsContent);
  writeFixtureFile(root, 'assets/index-entry.css', cssContent);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('checkDistBudgets', () => {
  it('defines the exact spec budget constants', () => {
    expect(BUDGETS.coreJsCssGzipBytes).toBe(220 * 1024);
    expect(BUDGETS.zone1Bytes).toBe(2.5 * 1024 * 1024);
    expect(BUDGETS.zone2Bytes).toBe(1.8 * 1024 * 1024);
    expect(BUDGETS.zone3Bytes).toBe(1.8 * 1024 * 1024);
    expect(BUDGETS.hdriBytes).toBe(100 * 1024);
    expect(BUDGETS.totalPayloadBytes).toBe(6.5 * 1024 * 1024);
  });

  it('passes when valid index.html, entry JS/CSS, lazy chunks, and assets are within all limits', () => {
    const dist = makeTempDist();
    writeBaseIndex(dist);

    // Lazy chunk > 220 KB raw & gzipped should NOT fail coreJsCssGzipBytes,
    // but SHOULD be counted in totalPayloadBytes.
    writeFixtureFile(dist, 'assets/postfx-lazy.js', randomBytes(250 * 1024));

    writeFixtureFile(dist, 'assets/models/runner.glb', new Uint8Array(100 * 1024));
    writeFixtureFile(dist, 'assets/models/z1_bpo.glb', new Uint8Array(200 * 1024));
    writeFixtureFile(dist, 'assets/models/z2_mall.glb', new Uint8Array(200 * 1024));
    writeFixtureFile(dist, 'assets/models/z3_rooftop.glb', new Uint8Array(200 * 1024));

    writeFixtureFile(dist, 'assets/env/z1_bpo.hdr', new Uint8Array(50 * 1024));
    writeFixtureFile(dist, 'assets/env/z2_mall.hdr', new Uint8Array(50 * 1024));
    writeFixtureFile(dist, 'assets/env/z3_rooftop.hdr', new Uint8Array(50 * 1024));

    writeFixtureFile(dist, 'assets/audio/sfx.ogg', new Uint8Array(60 * 1024));

    const result = checkDistBudgets(dist);

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.coreJsCssGzipBytes).toBeLessThanOrEqual(BUDGETS.coreJsCssGzipBytes);
    expect(result.zone1Bytes).toBeLessThanOrEqual(BUDGETS.zone1Bytes);
    expect(result.zone2Bytes).toBeLessThanOrEqual(BUDGETS.zone2Bytes);
    expect(result.zone3Bytes).toBeLessThanOrEqual(BUDGETS.zone3Bytes);
    expect(result.totalPayloadBytes).toBeGreaterThan(250 * 1024);
    expect(result.totalPayloadBytes).toBeLessThanOrEqual(BUDGETS.totalPayloadBytes);
  });

  it('fails with descriptive error when core gzipped JS+CSS exceeds 220 KB', () => {
    const dist = makeTempDist();
    // Incompressible random bytes ensure gzip output remains > 220 KB
    writeBaseIndex(dist, randomBytes(230 * 1024));

    const result = checkDistBudgets(dist);

    expect(result.ok).toBe(false);
    expect(result.coreJsCssGzipBytes).toBeGreaterThan(BUDGETS.coreJsCssGzipBytes);
    expect(result.errors.some((err) => /core/i.test(err) && /220\s*KB/i.test(err))).toBe(true);
  });

  it('fails with descriptive error when an HDRI file exceeds 100 KB', () => {
    const dist = makeTempDist();
    writeBaseIndex(dist);
    writeFixtureFile(dist, 'assets/env/z1_bpo.hdr', new Uint8Array(101 * 1024));

    const result = checkDistBudgets(dist);

    expect(result.ok).toBe(false);
    expect(result.errors.some((err) => /HDRI/i.test(err) && /100\s*KB/i.test(err))).toBe(true);
  });

  it('fails when Zone 2 lazy payload exceeds 1.8 MB', () => {
    const dist = makeTempDist();
    writeBaseIndex(dist);
    writeFixtureFile(dist, 'assets/models/z2_mall.glb', new Uint8Array(1.8 * 1024 * 1024));
    writeFixtureFile(dist, 'assets/env/z2_mall.hdr', new Uint8Array(50 * 1024));

    const result = checkDistBudgets(dist);

    expect(result.ok).toBe(false);
    expect(result.zone2Bytes).toBeGreaterThan(BUDGETS.zone2Bytes);
    expect(result.errors.some((err) => /Zone 2/i.test(err) && /1\.8\s*MB/i.test(err))).toBe(true);
  });

  it('fails when Boot + Zone 1 payload exceeds 2.5 MB', () => {
    const dist = makeTempDist();
    writeBaseIndex(dist);
    writeFixtureFile(dist, 'assets/models/z1_bpo.glb', new Uint8Array(2.5 * 1024 * 1024 + 1024));

    const result = checkDistBudgets(dist);

    expect(result.ok).toBe(false);
    expect(result.zone1Bytes).toBeGreaterThan(BUDGETS.zone1Bytes);
    expect(result.errors.some((err) => /Zone 1/i.test(err) && /2\.5\s*MB/i.test(err))).toBe(true);
  });

  it('fails when Zone 3 lazy payload exceeds 1.8 MB', () => {
    const dist = makeTempDist();
    writeBaseIndex(dist);
    writeFixtureFile(dist, 'assets/models/z3_rooftop.glb', new Uint8Array(1.8 * 1024 * 1024 + 1024));

    const result = checkDistBudgets(dist);

    expect(result.ok).toBe(false);
    expect(result.zone3Bytes).toBeGreaterThan(BUDGETS.zone3Bytes);
    expect(result.errors.some((err) => /Zone 3/i.test(err) && /1\.8\s*MB/i.test(err))).toBe(true);
  });

  it('fails when total shipped payload exceeds 6.5 MB', () => {
    const dist = makeTempDist();
    writeBaseIndex(dist);

    // Keep each individual zone & HDRI within its own ceiling, while exceeding 6.5 MB total
    writeFixtureFile(dist, 'assets/models/runner.glb', new Uint8Array(0.4 * 1024 * 1024));
    writeFixtureFile(dist, 'assets/models/z1_bpo.glb', new Uint8Array(1.9 * 1024 * 1024));
    writeFixtureFile(dist, 'assets/models/z2_mall.glb', new Uint8Array(1.7 * 1024 * 1024));
    writeFixtureFile(dist, 'assets/models/z3_rooftop.glb', new Uint8Array(1.7 * 1024 * 1024));
    writeFixtureFile(dist, 'assets/models/extra_props.glb', new Uint8Array(1.0 * 1024 * 1024));

    const result = checkDistBudgets(dist);

    expect(result.ok).toBe(false);
    expect(result.totalPayloadBytes).toBeGreaterThan(BUDGETS.totalPayloadBytes);
    expect(result.errors.some((err) => /total/i.test(err) && /6\.5\s*MB/i.test(err))).toBe(true);
  });
});
