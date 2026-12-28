import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

export const BUDGETS = Object.freeze({
  coreJsCssGzipBytes: 220 * 1024,
  zone1Bytes: 2.5 * 1024 * 1024,
  zone2Bytes: 1.8 * 1024 * 1024,
  zone3Bytes: 1.8 * 1024 * 1024,
  hdriBytes: 100 * 1024,
  totalPayloadBytes: 6.5 * 1024 * 1024,
});

const ASSET_SUBDIRS = new Set(['models', 'env', 'audio', 'decoders']);

function formatKB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function collectFiles(dirPath) {
  if (!existsSync(dirPath)) {
    return [];
  }
  const results = [];
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

function sumDirectoryBytes(dirPath) {
  return collectFiles(dirPath).reduce((sum, file) => sum + statSync(file).size, 0);
}

function fileSizeOrZero(filePath) {
  if (!existsSync(filePath)) {
    return 0;
  }
  const stat = statSync(filePath);
  return stat.isFile() ? stat.size : 0;
}

function gzipByteLength(filePath) {
  return gzipSync(readFileSync(filePath)).length;
}

function extractAttribute(attrs, attrName) {
  const regex = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = attrs.match(regex);
  if (!match) {
    return null;
  }
  return match[1] ?? match[2] ?? match[3] ?? null;
}

function parseEntryAssetsFromHtml(html) {
  const refs = [];

  for (const match of html.matchAll(/<script\b([^>]*)>/gi)) {
    const attrs = match[1] ?? '';
    const type = extractAttribute(attrs, 'type');
    const src = extractAttribute(attrs, 'src');
    if (type?.toLowerCase() === 'module' && src) {
      refs.push(src);
    }
  }

  for (const match of html.matchAll(/<link\b([^>]*)>/gi)) {
    const attrs = match[1] ?? '';
    const rel = extractAttribute(attrs, 'rel');
    const href = extractAttribute(attrs, 'href');
    if (rel?.toLowerCase().split(/\s+/).includes('stylesheet') && href) {
      refs.push(href);
    }
  }

  return [...new Set(refs)];
}

function resolveDistAssetPath(distDir, refPath) {
  const cleaned = refPath.split(/[?#]/)[0].replace(/^\/+/, '');
  return path.resolve(distDir, cleaned);
}

function collectLazyJsCssFiles(distDir, entrySet) {
  const assetsDir = path.join(distDir, 'assets');
  if (!existsSync(assetsDir)) {
    return [];
  }

  const results = [];
  for (const entry of readdirSync(assetsDir, { withFileTypes: true })) {
    const fullPath = path.resolve(assetsDir, entry.name);
    if (entry.isDirectory()) {
      if (!ASSET_SUBDIRS.has(entry.name)) {
        for (const nested of collectFiles(fullPath)) {
          const resolved = path.resolve(nested);
          if (/\.(?:js|css)$/i.test(resolved) && !entrySet.has(resolved)) {
            results.push(resolved);
          }
        }
      }
      continue;
    }

    if (entry.isFile() && /\.(?:js|css)$/i.test(entry.name) && !entrySet.has(fullPath)) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Checks built bundle and asset byte budgets inside `distDir`.
 */
export function checkDistBudgets(distDir) {
  const errors = [];
  const resolvedDist = path.resolve(distDir);
  const indexPath = path.join(resolvedDist, 'index.html');

  if (!existsSync(indexPath)) {
    return {
      ok: false,
      errors: [`Missing index.html at ${indexPath}. Run "npm run build" first.`],
      coreJsCssGzipBytes: 0,
      zone1Bytes: 0,
      zone2Bytes: 0,
      zone3Bytes: 0,
      totalPayloadBytes: 0,
    };
  }

  const html = readFileSync(indexPath, 'utf8');
  const entryRefs = parseEntryAssetsFromHtml(html);

  if (entryRefs.length === 0) {
    errors.push('No module script or stylesheet entry assets found in index.html.');
  }

  const entryPaths = new Set();
  let coreJsCssGzipBytes = 0;

  for (const ref of entryRefs) {
    if (/^(?:https?:)?\/\//i.test(ref)) {
      continue;
    }
    const assetPath = resolveDistAssetPath(resolvedDist, ref);
    if (!existsSync(assetPath)) {
      errors.push(`Missing entry asset referenced in index.html: ${ref}`);
      continue;
    }
    entryPaths.add(assetPath);
    coreJsCssGzipBytes += gzipByteLength(assetPath);
  }

  const lazyChunkPaths = collectLazyJsCssFiles(resolvedDist, entryPaths);
  let lazyJsCssGzipBytes = 0;
  for (const chunkPath of lazyChunkPaths) {
    lazyJsCssGzipBytes += gzipByteLength(chunkPath);
  }

  const modelsDir = path.join(resolvedDist, 'assets', 'models');
  const envDir = path.join(resolvedDist, 'assets', 'env');
  const audioDir = path.join(resolvedDist, 'assets', 'audio');

  const modelsBytes = sumDirectoryBytes(modelsDir);
  const envBytes = sumDirectoryBytes(envDir);
  const audioBytes = sumDirectoryBytes(audioDir);

  const zone1Bytes =
    coreJsCssGzipBytes +
    fileSizeOrZero(path.join(modelsDir, 'runner.glb')) +
    fileSizeOrZero(path.join(modelsDir, 'z1_bpo.glb')) +
    fileSizeOrZero(path.join(envDir, 'z1_bpo.hdr')) +
    audioBytes;

  const zone2Bytes =
    fileSizeOrZero(path.join(modelsDir, 'z2_mall.glb')) +
    fileSizeOrZero(path.join(envDir, 'z2_mall.hdr'));

  const zone3Bytes =
    fileSizeOrZero(path.join(modelsDir, 'z3_rooftop.glb')) +
    fileSizeOrZero(path.join(envDir, 'z3_rooftop.hdr'));

  const totalPayloadBytes =
    coreJsCssGzipBytes + lazyJsCssGzipBytes + modelsBytes + envBytes + audioBytes;

  if (coreJsCssGzipBytes > BUDGETS.coreJsCssGzipBytes) {
    errors.push(
      `Core JS+CSS gzipped (${formatKB(coreJsCssGzipBytes)}) exceeds 220 KB ceiling (${BUDGETS.coreJsCssGzipBytes} bytes).`,
    );
  }

  if (zone1Bytes > BUDGETS.zone1Bytes) {
    errors.push(
      `Boot + Zone 1 payload (${formatMB(zone1Bytes)}) exceeds 2.5 MB ceiling (${BUDGETS.zone1Bytes} bytes).`,
    );
  }

  if (zone2Bytes > BUDGETS.zone2Bytes) {
    errors.push(
      `Zone 2 lazy payload (${formatMB(zone2Bytes)}) exceeds 1.8 MB ceiling (${BUDGETS.zone2Bytes} bytes).`,
    );
  }

  if (zone3Bytes > BUDGETS.zone3Bytes) {
    errors.push(
      `Zone 3 lazy payload (${formatMB(zone3Bytes)}) exceeds 1.8 MB ceiling (${BUDGETS.zone3Bytes} bytes).`,
    );
  }

  for (const envFile of collectFiles(envDir)) {
    if (!envFile.toLowerCase().endsWith('.hdr')) {
      continue;
    }
    const size = statSync(envFile).size;
    if (size > BUDGETS.hdriBytes) {
      const rel = path.relative(resolvedDist, envFile).replace(/\\/g, '/');
      errors.push(
        `HDRI "${rel}" (${formatKB(size)}) exceeds 100 KB ceiling (${BUDGETS.hdriBytes} bytes).`,
      );
    }
  }

  if (totalPayloadBytes > BUDGETS.totalPayloadBytes) {
    errors.push(
      `Total shipped payload (${formatMB(totalPayloadBytes)}) exceeds 6.5 MB ceiling (${BUDGETS.totalPayloadBytes} bytes).`,
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    coreJsCssGzipBytes,
    zone1Bytes,
    zone2Bytes,
    zone3Bytes,
    totalPayloadBytes,
  };
}

function isExecutedDirectly() {
  if (!process.argv[1]) {
    return false;
  }
  try {
    const entryReal = realpathSync(process.argv[1]);
    const selfReal = realpathSync(fileURLToPath(import.meta.url));
    return process.platform === 'win32'
      ? entryReal.toLowerCase() === selfReal.toLowerCase()
      : entryReal === selfReal;
  } catch {
    return false;
  }
}

if (isExecutedDirectly()) {
  const targetDir = path.resolve(process.cwd(), process.argv[2] ?? 'dist');
  const result = checkDistBudgets(targetDir);

  const rows = [
    ['Core JS + CSS (gz)', formatKB(result.coreJsCssGzipBytes), '220.0 KB'],
    ['Boot + Zone 1', formatMB(result.zone1Bytes), '2.50 MB'],
    ['Zone 2 lazy', formatMB(result.zone2Bytes), '1.80 MB'],
    ['Zone 3 lazy', formatMB(result.zone3Bytes), '1.80 MB'],
    ['Total payload', formatMB(result.totalPayloadBytes), '6.50 MB'],
  ];

  console.log(`Asset & Bundle Budget Check (${targetDir})`);
  console.log('----------------------------------------------------');
  for (const [label, actual, limit] of rows) {
    console.log(`${label.padEnd(22)} ${actual.padStart(10)} / ${limit}`);
  }
  console.log('----------------------------------------------------');

  if (!result.ok) {
    console.error('Budget check FAILED:');
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log('Budget check PASSED.');
  process.exit(0);
}
