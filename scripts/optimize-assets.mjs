import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXPORTED_DIR = path.join(ROOT_DIR, 'assets-src', 'exported');
const OUTPUT_DIR = path.join(ROOT_DIR, 'public', 'assets', 'models');

function resolveGltfTransformBin() {
  const localBin = path.join(
    ROOT_DIR,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'gltf-transform.cmd' : 'gltf-transform',
  );
  if (existsSync(localBin)) {
    return { cmd: localBin, prefixArgs: [] };
  }
  return {
    cmd: process.platform === 'win32' ? 'npx.cmd' : 'npx',
    prefixArgs: ['--no-install', 'gltf-transform'],
  };
}

function runTransform(bin, args) {
  execFileSync(bin.cmd, [...bin.prefixArgs, ...args], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
  });
}

function optimizeGlb(bin, inputPath, outputPath) {
  const tempBase = `${outputPath}.tmp`;
  const step1 = `${tempBase}.dedupe.glb`;
  const step2 = `${tempBase}.prune.glb`;
  const step3 = `${tempBase}.resize.glb`;
  const step4 = `${tempBase}.webp.glb`;

  try {
    runTransform(bin, ['dedupe', inputPath, step1]);
    runTransform(bin, ['prune', step1, step2]);
    runTransform(bin, ['resize', step2, step3, '--width', '1024', '--height', '1024']);
    runTransform(bin, ['webp', step3, step4]);
    runTransform(bin, ['draco', step4, outputPath]);
  } finally {
    for (const tmp of [step1, step2, step3, step4]) {
      if (existsSync(tmp)) {
        rmSync(tmp, { force: true });
      }
    }
  }
}

function main() {
  if (!existsSync(EXPORTED_DIR)) {
    console.log(
      '[assets:optimize] No assets-src/exported directory found (greybox mode). Skipping GLB optimization.',
    );
    return;
  }

  const glbFiles = readdirSync(EXPORTED_DIR)
    .filter((name) => name.toLowerCase().endsWith('.glb'))
    .sort();

  if (glbFiles.length === 0) {
    console.log(
      '[assets:optimize] No .glb files found in assets-src/exported/ (greybox mode). Skipping GLB optimization.',
    );
    return;
  }

  mkdirSync(OUTPUT_DIR, { recursive: true });
  const bin = resolveGltfTransformBin();

  for (const fileName of glbFiles) {
    const inputPath = path.join(EXPORTED_DIR, fileName);
    const outputPath = path.join(OUTPUT_DIR, fileName);
    console.log(`[assets:optimize] Optimizing ${fileName} -> public/assets/models/${fileName}`);
    optimizeGlb(bin, inputPath, outputPath);
  }

  console.log(`[assets:optimize] Optimized ${glbFiles.length} GLB file(s).`);
}

main();
