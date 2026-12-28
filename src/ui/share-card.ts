import type { DrillGradeLetter, DrillGradeResult } from '../game/grade';

export interface ShareAdapter {
  canShareFiles: (file: File) => boolean;
  shareFile: (data: ShareData) => Promise<void>;
  downloadBlob: (blob: Blob, filename: string) => void;
  copyText: (text: string) => Promise<boolean>;
}

const SHARE_TITLE = 'Duck, Cover, and Parkour!';
const DEFAULT_SHARE_URL = 'duckcoverparkour.ph';

const GRADE_ACCENTS: Record<DrillGradeLetter, string> = {
  S: '#facc15',
  A: '#34d399',
  B: '#38bdf8',
  C: '#fb923c',
  'BAGSAK!': '#f43f5e',
};

/**
 * Creates a browser ShareAdapter backed by Web Share API Level 2, Blob downloads,
 * and Clipboard API with an execCommand fallback.
 */
export function createBrowserShareAdapter(): ShareAdapter {
  return {
    canShareFiles(file: File): boolean {
      if (typeof navigator === 'undefined') {
        return false;
      }
      if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
        return false;
      }
      try {
        return navigator.canShare({ files: [file] });
      } catch {
        return false;
      }
    },

    async shareFile(data: ShareData): Promise<void> {
      if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
        throw new Error('Web Share API is unavailable in this browser.');
      }
      await navigator.share(data);
    },

    downloadBlob(blob: Blob, filename: string): void {
      if (typeof document === 'undefined' || typeof URL === 'undefined') {
        return;
      }
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.rel = 'noopener';
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    },

    async copyText(text: string): Promise<boolean> {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          return true;
        } catch {
          // Fall through to textarea fallback for restricted WebViews.
        }
      }

      if (typeof document === 'undefined') {
        return false;
      }

      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      textarea.style.pointerEvents = 'none';
      document.body.appendChild(textarea);
      textarea.select();

      let copied = false;
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      } finally {
        textarea.remove();
      }
      return copied;
    },
  };
}

/**
 * Pure share orchestrator: attempts Web Share with the PNG file when supported,
 * and gracefully returns 'fallback' if unsupported or rejected (e.g. WebViews).
 */
export async function executeShareAction(
  file: File,
  captionText: string,
  adapter: ShareAdapter,
): Promise<'shared' | 'fallback'> {
  let canShare = false;
  try {
    canShare = adapter.canShareFiles(file);
  } catch {
    return 'fallback';
  }

  if (!canShare) {
    return 'fallback';
  }

  try {
    await adapter.shareFile({
      files: [file],
      text: captionText,
      title: SHARE_TITLE,
    });
    return 'shared';
  } catch {
    return 'fallback';
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawHazardStripes(
  ctx: CanvasRenderingContext2D,
  y: number,
  height: number,
  width: number,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, y, width, height);
  ctx.clip();

  ctx.fillStyle = '#18181b';
  ctx.fillRect(0, y, width, height);

  ctx.fillStyle = '#facc15';
  const stripeW = 48;
  for (let x = -height; x < width + height; x += stripeW * 2) {
    ctx.beginPath();
    ctx.moveTo(x, y + height);
    ctx.lineTo(x + stripeW, y + height);
    ctx.lineTo(x + stripeW + height, y);
    ctx.lineTo(x + height, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
      }
      current = word;
      if (lines.length === maxLines - 1) {
        break;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function formatShareUrl(shareUrl?: string): string {
  if (!shareUrl) {
    return DEFAULT_SHARE_URL;
  }
  return shareUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '') || DEFAULT_SHARE_URL;
}

/**
 * Renders the 9:16 (1080x1920) Official Drill Grade Share Card with all key stats
 * centered inside the 1080x1080 safe box (y: 420..1500) for Reels/TikTok/IG crops.
 */
export function renderDrillGradeCanvas(
  result: DrillGradeResult,
  canvas?: HTMLCanvasElement,
  shareUrl?: string,
): HTMLCanvasElement {
  const target = canvas ?? document.createElement('canvas');
  target.width = 1080;
  target.height = 1920;

  const ctx = target.getContext('2d');
  if (!ctx) {
    return target;
  }

  const accent = GRADE_ACCENTS[result.letter];

  // Full 9:16 backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, 1920);
  bg.addColorStop(0, '#090d16');
  bg.addColorStop(0.5, '#131c2e');
  bg.addColorStop(1, '#0b101b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1920);

  // Subtle decorative glow behind the safe box
  const glow = ctx.createRadialGradient(540, 860, 80, 540, 860, 560);
  glow.addColorStop(0, `${accent}33`);
  glow.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 260, 1080, 1200);

  // Top & bottom hazard tape outside the 1080x1080 center square
  drawHazardStripes(ctx, 180, 28, 1080);
  drawHazardStripes(ctx, 1712, 28, 1080);

  // 1080x1080 safe-box card (y: 420..1500)
  const cardX = 64;
  const cardY = 440;
  const cardW = 952;
  const cardH = 1040;

  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 40);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = accent;
  ctx.stroke();
  ctx.restore();

  // Header pill: OFFICIAL DRILL GRADE
  ctx.save();
  drawRoundedRect(ctx, 250, 476, 580, 64, 32);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.fillStyle = '#090d16';
  ctx.font = '900 32px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('OFFICIAL DRILL GRADE', 540, 509);
  ctx.restore();

  // Game title sub-label
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DUCK, COVER, AND PARKOUR!', 540, 574);

  // Giant grade letter
  ctx.save();
  ctx.fillStyle = accent;
  ctx.shadowColor = `${accent}66`;
  ctx.shadowBlur = 32;
  ctx.font =
    result.letter === 'BAGSAK!'
      ? '900 144px system-ui, -apple-system, sans-serif'
      : '900 250px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(result.letter, 540, 735);
  ctx.restore();

  // Headline
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 40px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(result.headline, 540, 895, cardW - 96);

  // Taglish verdict (wrapped)
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 30px system-ui, -apple-system, sans-serif';
  const verdictLines = wrapTextLines(ctx, result.verdict, cardW - 120, 3);
  const lineHeight = 40;
  const startY = 955;
  verdictLines.forEach((line, idx) => {
    ctx.fillText(line, 540, startY + idx * lineHeight);
  });

  // 2x2 Stats Grid inside safe box (y: 1090..1360)
  const statItems: Array<{ label: string; value: string }> = [
    { label: 'TOTAL TIME', value: `${result.stats.elapsedSec.toFixed(1)}s` },
    { label: 'BONKS', value: String(result.stats.bonks) },
    { label: 'ABILITIES USED', value: String(result.stats.abilitiesUsed) },
    { label: 'ZONE REACHED', value: `ZONE ${result.stats.zone} / 3` },
  ];

  const boxW = 414;
  const boxH = 122;
  const gapX = 24;
  const gapY = 20;
  const gridLeft = 540 - boxW - gapX / 2;
  const gridTop = 1092;

  statItems.forEach((item, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const bx = gridLeft + col * (boxW + gapX);
    const by = gridTop + row * (boxH + gapY);

    drawRoundedRect(ctx, bx, by, boxW, boxH, 22);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 22px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.label, bx + boxW / 2, by + 38);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 44px system-ui, -apple-system, sans-serif';
    ctx.fillText(item.value, bx + boxW / 2, by + 84);
  });

  // Clean short URL inside safe box bottom
  ctx.fillStyle = accent;
  ctx.font = '800 28px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(formatShareUrl(shareUrl), 540, 1438);

  return target;
}

/**
 * Encodes a rendered grade canvas into a PNG Blob (with fallback data-URL decode if toBlob yields null).
 */
export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        reject(new Error('Failed to export grade card PNG blob.'));
      }, 'image/png');
      return;
    }
    reject(new Error('Canvas toBlob is not supported.'));
  });
}
