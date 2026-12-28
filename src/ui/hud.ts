import type { QualityTier } from '../core/quality';
import type { AbilityId, AbilityLoadout, AbilitySlot } from '../game/abilities';
import type { DrillGradeResult } from '../game/grade';
import type { RunPhase, RunSnapshot } from '../game/state';
import {
  canvasToPngBlob,
  createBrowserShareAdapter,
  executeShareAction,
  renderDrillGradeCanvas,
  type ShareAdapter,
} from './share-card';
import type { StickVisualState, TouchButtonRole } from './touch';

export interface HudCallbacks {
  onPlay: () => void;
  onRespawn: () => void;
  onQuit: () => void;
  onToggleMute: () => void;
  onToggleQuality: () => void;
  onPlayAgain: () => void;
}

const STYLE_ATTR = 'data-dcp-hud-styles';
const COOLDOWN_RADIUS = 24;
const COOLDOWN_CIRCUMFERENCE = 2 * Math.PI * COOLDOWN_RADIUS;

const ABILITY_META: Record<AbilityId, { shortLabel: string; testId: string }> = {
  dash: { shortLabel: 'TSINELAS', testId: 'btn-dash' },
  shield: { shortLabel: 'COVER', testId: 'btn-shield' },
  shockwave: { shortLabel: 'BAYAD!', testId: 'btn-shockwave' },
};

const HUD_CSS = `
.dcp-hud-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 20;
  overflow: hidden;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  color: #f8fafc;
}

.dcp-hud-root button {
  font-family: inherit;
  cursor: pointer;
  border: none;
  outline: none;
  -webkit-tap-highlight-color: transparent;
}

.dcp-top-strip {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: calc(env(safe-area-inset-top, 0px) + 10px)
           calc(env(safe-area-inset-right, 0px) + 12px)
           8px
           calc(env(safe-area-inset-left, 0px) + 12px);
  background: linear-gradient(180deg, rgba(9, 13, 22, 0.72) 0%, rgba(9, 13, 22, 0) 100%);
  transition: opacity 0.18s ease;
}

.dcp-top-strip.is-hidden {
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
}

.dcp-top-strip.is-hidden .dcp-top-btn {
  pointer-events: none;
}

.dcp-top-left,
.dcp-top-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.dcp-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.82);
  border: 1px solid rgba(148, 163, 184, 0.32);
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.04em;
  color: #f8fafc;
  backdrop-filter: blur(6px);
}

.dcp-zone-pill {
  color: #facc15;
  border-color: rgba(250, 204, 21, 0.45);
}

.dcp-timer-pill {
  font-variant-numeric: tabular-nums;
  font-size: 13px;
  letter-spacing: 0.05em;
}

.dcp-top-btn {
  pointer-events: auto;
  touch-action: manipulation;
  height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.84);
  border: 1px solid rgba(148, 163, 184, 0.36);
  color: #e2e8f0;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.03em;
}

.dcp-top-btn:active {
  transform: scale(0.95);
}

.dcp-top-btn.is-quit {
  background: rgba(127, 29, 29, 0.85);
  border-color: rgba(248, 113, 113, 0.5);
  color: #fecaca;
}

.dcp-caption-band {
  position: absolute;
  top: calc(env(safe-area-inset-top, 0px) + 64px);
  left: 50%;
  transform: translateX(-50%) scale(0.92);
  max-width: min(88vw, 420px);
  padding: 8px 16px;
  border-radius: 14px;
  font-size: clamp(16px, 4.4vw, 22px);
  font-weight: 900;
  text-align: center;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  text-shadow: 0 2px 0 rgba(0, 0, 0, 0.75);
  opacity: 0;
  transition: opacity 0.16s ease, transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
  pointer-events: none;
}

.dcp-caption-band.is-visible {
  opacity: 1;
  transform: translateX(-50%) scale(1);
}

.dcp-caption-band.tone-info {
  background: rgba(15, 23, 42, 0.88);
  border: 2px solid #facc15;
  color: #fef08a;
}

.dcp-caption-band.tone-hype {
  background: rgba(6, 78, 59, 0.92);
  border: 2px solid #34d399;
  color: #ecfdf5;
}

.dcp-caption-band.tone-bonk {
  background: rgba(136, 19, 55, 0.94);
  border: 2px solid #fb7185;
  color: #ffe4e6;
}

.dcp-fallback-banner {
  position: absolute;
  top: calc(env(safe-area-inset-top, 0px) + 114px);
  left: 50%;
  transform: translateX(-50%);
  max-width: min(90vw, 420px);
  padding: 8px 14px;
  border-radius: 10px;
  background: rgba(30, 41, 59, 0.96);
  border: 1px solid #facc15;
  color: #fef9c3;
  font-size: 12px;
  font-weight: 700;
  text-align: center;
  z-index: 40;
  display: none;
}

.dcp-fallback-banner.is-visible {
  display: block;
}

.dcp-bonk-flash {
  position: absolute;
  inset: 0;
  pointer-events: none;
  box-shadow: inset 0 0 64px rgba(244, 63, 94, 0.72);
  opacity: 0;
  transition: opacity 0.14s ease;
}

.dcp-bonk-flash.is-visible {
  opacity: 1;
}

.dcp-stick-ring {
  position: fixed;
  width: 112px;
  height: 112px;
  margin-left: -56px;
  margin-top: -56px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.34);
  border: 2px solid rgba(248, 250, 252, 0.45);
  box-shadow: 0 0 18px rgba(0, 0, 0, 0.35);
  pointer-events: none;
  display: none;
}

.dcp-stick-ring.is-active {
  display: block;
}

.dcp-stick-knob {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 48px;
  height: 48px;
  margin-left: -24px;
  margin-top: -24px;
  border-radius: 999px;
  background: rgba(250, 204, 21, 0.88);
  border: 2px solid #0f172a;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
}

.dcp-controls-arc {
  position: absolute;
  right: calc(env(safe-area-inset-right, 0px) + 12px);
  bottom: calc(env(safe-area-inset-bottom, 0px) + 14px);
  width: 188px;
  height: 188px;
  pointer-events: none;
}

.dcp-controls-arc.is-hidden {
  display: none;
}

.dcp-jump-btn {
  position: absolute;
  left: 108px;
  top: 108px;
  width: 72px;
  height: 72px;
  border-radius: 999px;
  pointer-events: auto;
  touch-action: none;
  background: radial-gradient(circle at 35% 30%, #fde047, #eab308);
  color: #090d16;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.05em;
  border: 3px solid #fef9c3;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
}

.dcp-jump-btn:active {
  transform: scale(0.93);
}

.dcp-ability-btn {
  position: absolute;
  width: 54px;
  height: 54px;
  padding: 0;
  border-radius: 999px;
  pointer-events: auto;
  touch-action: none;
  background: rgba(15, 23, 42, 0.88);
  color: #f8fafc;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.42);
}

.dcp-ability-btn[data-role="shockwave"] {
  left: 117px;
  top: 25px;
}

.dcp-ability-btn[data-role="shield"] {
  left: 52px;
  top: 52px;
}

.dcp-ability-btn[data-role="dash"] {
  left: 25px;
  top: 117px;
}

.dcp-ability-svg {
  position: absolute;
  inset: 0;
  width: 54px;
  height: 54px;
  transform: rotate(-90deg);
  pointer-events: none;
}

.dcp-ability-track {
  fill: none;
  stroke: rgba(148, 163, 184, 0.28);
  stroke-width: 4;
}

.dcp-ability-progress {
  fill: none;
  stroke: #38bdf8;
  stroke-width: 4;
  stroke-linecap: round;
  transition: stroke-dashoffset 0.06s linear;
}

.dcp-ability-btn.is-ready .dcp-ability-progress {
  stroke: #34d399;
}

.dcp-ability-btn.is-active {
  box-shadow: 0 0 18px rgba(250, 204, 21, 0.72);
}

.dcp-ability-btn.is-active .dcp-ability-progress {
  stroke: #facc15;
}

.dcp-ability-btn.is-cooling {
  opacity: 0.78;
}

@keyframes dcp-ready-pulse {
  0% { transform: scale(1); box-shadow: 0 0 0 0 rgba(52, 211, 153, 0.65); }
  55% { transform: scale(1.09); box-shadow: 0 0 0 10px rgba(52, 211, 153, 0); }
  100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(52, 211, 153, 0); }
}

.dcp-ability-btn.just-ready {
  animation: dcp-ready-pulse 0.55s ease-out;
}

.dcp-ability-label {
  position: relative;
  z-index: 1;
  font-size: 9px;
  font-weight: 900;
  letter-spacing: 0.02em;
  line-height: 1.05;
  text-align: center;
}

.dcp-ability-cd {
  position: relative;
  z-index: 1;
  font-size: 9px;
  font-weight: 800;
  color: #facc15;
  line-height: 1;
  margin-top: 2px;
  font-variant-numeric: tabular-nums;
}

.dcp-ability-btn.is-ready .dcp-ability-cd {
  display: none;
}

.dcp-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: calc(env(safe-area-inset-top, 0px) + 16px)
           16px
           calc(env(safe-area-inset-bottom, 0px) + 16px)
           16px;
  background: rgba(9, 13, 22, 0.78);
  backdrop-filter: blur(8px);
  pointer-events: auto;
}

.dcp-overlay.is-hidden {
  display: none;
}

.dcp-card {
  width: min(92vw, 400px);
  padding: 24px 20px;
  border-radius: 22px;
  background: rgba(15, 23, 42, 0.96);
  border: 2px solid rgba(250, 204, 21, 0.6);
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6);
  text-align: center;
}

.dcp-badge {
  display: inline-block;
  padding: 4px 12px;
  border-radius: 999px;
  background: #facc15;
  color: #090d16;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  margin-bottom: 10px;
}

.dcp-title-h1 {
  margin: 0 0 8px 0;
  font-size: clamp(24px, 6.4vw, 32px);
  font-weight: 900;
  line-height: 1.08;
  letter-spacing: 0.02em;
}

.dcp-subtitle {
  margin: 0 0 18px 0;
  font-size: 13px;
  line-height: 1.45;
  color: #cbd5e1;
}

.dcp-primary-btn {
  width: 100%;
  height: 48px;
  border-radius: 14px;
  background: linear-gradient(135deg, #fde047, #f59e0b);
  color: #090d16;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  touch-action: manipulation;
}

.dcp-primary-btn:active {
  transform: scale(0.98);
}

.dcp-grade-card {
  width: min(94vw, 400px);
  max-height: calc(100vh - 28px);
  padding: 14px;
  border-radius: 20px;
  background: rgba(15, 23, 42, 0.96);
  border: 2px solid rgba(250, 204, 21, 0.55);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.dcp-grade-canvas {
  width: auto;
  max-width: 100%;
  max-height: min(56vh, 440px);
  aspect-ratio: 9 / 16;
  border-radius: 12px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: #090d16;
}

.dcp-grade-actions {
  width: 100%;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.dcp-sec-btn {
  height: 40px;
  border-radius: 11px;
  background: rgba(30, 41, 59, 0.95);
  border: 1px solid rgba(148, 163, 184, 0.38);
  color: #f8fafc;
  font-size: 12px;
  font-weight: 800;
  touch-action: manipulation;
}

.dcp-sec-btn.is-accent {
  background: rgba(56, 189, 248, 0.22);
  border-color: #38bdf8;
  color: #e0f2fe;
}

.dcp-grade-actions .dcp-primary-btn {
  grid-column: 1 / -1;
  height: 44px;
  font-size: 14px;
}

.dcp-swap-spinner {
  width: 36px;
  height: 36px;
  margin: 0 auto 12px auto;
  border-radius: 999px;
  border: 3px solid rgba(250, 204, 21, 0.24);
  border-top-color: #facc15;
  animation: dcp-spin 0.8s linear infinite;
}

@keyframes dcp-spin {
  to { transform: rotate(360deg); }
}
`;

export function formatStopwatch(elapsedSec: number): string {
  const clamped = Math.max(0, elapsedSec);
  const tenthsTotal = Math.floor(clamped * 10 + 1e-6);
  const mins = Math.floor(tenthsTotal / 600);
  const secs = Math.floor((tenthsTotal % 600) / 10);
  const tenths = tenthsTotal % 10;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

interface AbilityDomNode {
  button: HTMLButtonElement;
  progressCircle: SVGCircleElement;
  cdText: HTMLSpanElement;
  wasCooling: boolean;
}

export class GameHud {
  private readonly doc: Document;
  private readonly root: HTMLDivElement;
  private readonly topStrip: HTMLDivElement;
  private readonly zonePill: HTMLSpanElement;
  private readonly timerPill: HTMLSpanElement;
  private readonly qualityBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly respawnBtn: HTMLButtonElement;
  private readonly endDrillBtn: HTMLButtonElement;

  private readonly captionBand: HTMLDivElement;
  private readonly fallbackBanner: HTMLDivElement;
  private readonly bonkFlash: HTMLDivElement;

  private readonly stickRing: HTMLDivElement;
  private readonly stickKnob: HTMLDivElement;

  private readonly controlsArc: HTMLDivElement;
  private readonly jumpBtn: HTMLButtonElement;
  private readonly abilityNodes: Record<AbilityId, AbilityDomNode>;

  private readonly titleOverlay: HTMLDivElement;
  private readonly playBtn: HTMLButtonElement;

  private readonly swapOverlay: HTMLDivElement;
  private readonly swapHeadlineEl: HTMLHeadingElement;
  private readonly swapSpinner: HTMLDivElement;
  private readonly swapSubEl: HTMLParagraphElement;

  private readonly gradeModal: HTMLDivElement;
  private readonly gradeCanvas: HTMLCanvasElement;
  private readonly shareBtn: HTMLButtonElement;
  private readonly downloadPngBtn: HTMLButtonElement;
  private readonly copyCaptionBtn: HTMLButtonElement;
  private readonly playAgainBtn: HTMLButtonElement;

  private readonly callbacks: HudCallbacks;
  private readonly shareAdapter: ShareAdapter;
  private readonly cleanups: Array<() => void> = [];

  private currentGrade: DrillGradeResult | null = null;
  private captionTimer: ReturnType<typeof setTimeout> | null = null;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private copyLabelTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly readyTimers = new Map<AbilityId, ReturnType<typeof setTimeout>>();

  constructor(container: HTMLElement, callbacks: HudCallbacks) {
    this.doc = container.ownerDocument;
    this.callbacks = callbacks;
    this.shareAdapter = createBrowserShareAdapter();

    this.ensureStyles();

    this.root = this.doc.createElement('div');
    this.root.className = 'dcp-hud-root';

    // Top Strip
    this.topStrip = this.doc.createElement('div');
    this.topStrip.className = 'dcp-top-strip is-hidden';

    const topLeft = this.doc.createElement('div');
    topLeft.className = 'dcp-top-left';

    this.zonePill = this.doc.createElement('span');
    this.zonePill.className = 'dcp-pill dcp-zone-pill';
    this.zonePill.dataset.testid = 'hud-zone';
    this.zonePill.textContent = 'Z1 · BPO FLOOR';

    this.timerPill = this.doc.createElement('span');
    this.timerPill.className = 'dcp-pill dcp-timer-pill';
    this.timerPill.dataset.testid = 'hud-timer';
    this.timerPill.textContent = '00:00.0';

    topLeft.append(this.zonePill, this.timerPill);

    const topRight = this.doc.createElement('div');
    topRight.className = 'dcp-top-right';

    this.qualityBtn = this.makeTopButton('HQ', 'Toggle quality tier');
    this.muteBtn = this.makeTopButton('SFX', 'Toggle mute');
    this.respawnBtn = this.makeTopButton('↺', 'Quick respawn');
    this.endDrillBtn = this.makeTopButton('End Drill', 'End drill early', 'is-quit');
    this.endDrillBtn.dataset.testid = 'end-drill-btn';

    topRight.append(this.qualityBtn, this.muteBtn, this.respawnBtn, this.endDrillBtn);
    this.topStrip.append(topLeft, topRight);

    // Captions, Banner, Bonk Flash
    this.captionBand = this.doc.createElement('div');
    this.captionBand.className = 'dcp-caption-band tone-info';

    this.fallbackBanner = this.doc.createElement('div');
    this.fallbackBanner.className = 'dcp-fallback-banner';

    this.bonkFlash = this.doc.createElement('div');
    this.bonkFlash.className = 'dcp-bonk-flash';

    // Floating Thumbstick Visual
    this.stickRing = this.doc.createElement('div');
    this.stickRing.className = 'dcp-stick-ring';
    this.stickKnob = this.doc.createElement('div');
    this.stickKnob.className = 'dcp-stick-knob';
    this.stickRing.appendChild(this.stickKnob);

    // Ergonomic Thumb Arc (bottom-right)
    this.controlsArc = this.doc.createElement('div');
    this.controlsArc.className = 'dcp-controls-arc is-hidden';

    this.jumpBtn = this.doc.createElement('button');
    this.jumpBtn.type = 'button';
    this.jumpBtn.className = 'dcp-jump-btn';
    this.jumpBtn.dataset.testid = 'btn-jump';
    this.jumpBtn.textContent = 'JUMP';

    this.abilityNodes = {
      dash: this.createAbilityButton('dash'),
      shield: this.createAbilityButton('shield'),
      shockwave: this.createAbilityButton('shockwave'),
    };

    this.controlsArc.append(
      this.abilityNodes.shockwave.button,
      this.abilityNodes.shield.button,
      this.abilityNodes.dash.button,
      this.jumpBtn,
    );

    // Title Overlay
    this.titleOverlay = this.doc.createElement('div');
    this.titleOverlay.className = 'dcp-overlay';
    const titleCard = this.doc.createElement('div');
    titleCard.className = 'dcp-card';

    const titleBadge = this.doc.createElement('div');
    titleBadge.className = 'dcp-badge';
    titleBadge.textContent = 'EARTHQUAKE DRILL RUN';

    const titleH1 = this.doc.createElement('h1');
    titleH1.className = 'dcp-title-h1';
    titleH1.textContent = 'DUCK, COVER, AND PARKOUR!';

    const titleSub = this.doc.createElement('p');
    titleSub.className = 'dcp-subtitle';
    titleSub.textContent =
      'Takbo sa BPO floor, iwas sa lumilipad na monobloc, at umabot sa rooftop exit!';

    this.playBtn = this.doc.createElement('button');
    this.playBtn.type = 'button';
    this.playBtn.className = 'dcp-primary-btn';
    this.playBtn.dataset.testid = 'play-btn';
    this.playBtn.textContent = 'START DRILL';

    titleCard.append(titleBadge, titleH1, titleSub, this.playBtn);
    this.titleOverlay.appendChild(titleCard);

    // Zone-Swap Overlay
    this.swapOverlay = this.doc.createElement('div');
    this.swapOverlay.className = 'dcp-overlay is-hidden';
    const swapCard = this.doc.createElement('div');
    swapCard.className = 'dcp-card';

    this.swapSpinner = this.doc.createElement('div');
    this.swapSpinner.className = 'dcp-swap-spinner';

    const swapBadge = this.doc.createElement('div');
    swapBadge.className = 'dcp-badge';
    swapBadge.textContent = 'ZONE TRANSITION';

    this.swapHeadlineEl = this.doc.createElement('h2');
    this.swapHeadlineEl.className = 'dcp-title-h1';
    this.swapHeadlineEl.textContent = 'NEXT: FOOD COURT!';

    this.swapSubEl = this.doc.createElement('p');
    this.swapSubEl.className = 'dcp-subtitle';
    this.swapSubEl.textContent = 'Timer paused — bracing for aftershock...';

    swapCard.append(this.swapSpinner, swapBadge, this.swapHeadlineEl, this.swapSubEl);
    this.swapOverlay.appendChild(swapCard);

    // Grade Modal
    this.gradeModal = this.doc.createElement('div');
    this.gradeModal.className = 'dcp-overlay is-hidden';
    this.gradeModal.dataset.testid = 'grade-modal';

    const gradeCard = this.doc.createElement('div');
    gradeCard.className = 'dcp-grade-card';

    this.gradeCanvas = this.doc.createElement('canvas');
    this.gradeCanvas.className = 'dcp-grade-canvas';
    this.gradeCanvas.dataset.testid = 'grade-canvas';
    this.gradeCanvas.width = 1080;
    this.gradeCanvas.height = 1920;

    const actions = this.doc.createElement('div');
    actions.className = 'dcp-grade-actions';

    this.shareBtn = this.doc.createElement('button');
    this.shareBtn.type = 'button';
    this.shareBtn.className = 'dcp-sec-btn is-accent';
    this.shareBtn.dataset.testid = 'share-btn';
    this.shareBtn.textContent = 'Share Grade';
    this.shareBtn.style.gridColumn = '1 / -1';

    this.downloadPngBtn = this.doc.createElement('button');
    this.downloadPngBtn.type = 'button';
    this.downloadPngBtn.className = 'dcp-sec-btn';
    this.downloadPngBtn.dataset.testid = 'download-png-btn';
    this.downloadPngBtn.textContent = 'Download PNG';

    this.copyCaptionBtn = this.doc.createElement('button');
    this.copyCaptionBtn.type = 'button';
    this.copyCaptionBtn.className = 'dcp-sec-btn';
    this.copyCaptionBtn.dataset.testid = 'copy-caption-btn';
    this.copyCaptionBtn.textContent = 'Copy Caption';

    this.playAgainBtn = this.doc.createElement('button');
    this.playAgainBtn.type = 'button';
    this.playAgainBtn.className = 'dcp-primary-btn';
    this.playAgainBtn.dataset.testid = 'play-again-btn';
    this.playAgainBtn.textContent = 'PLAY AGAIN';

    actions.append(this.shareBtn, this.downloadPngBtn, this.copyCaptionBtn, this.playAgainBtn);
    gradeCard.append(this.gradeCanvas, actions);
    this.gradeModal.appendChild(gradeCard);

    this.root.append(
      this.bonkFlash,
      this.topStrip,
      this.captionBand,
      this.fallbackBanner,
      this.stickRing,
      this.controlsArc,
      this.titleOverlay,
      this.swapOverlay,
      this.gradeModal,
    );

    container.appendChild(this.root);
    this.bindEvents();
  }

  getActionButtons(): Partial<Record<TouchButtonRole, HTMLElement>> {
    return {
      jump: this.jumpBtn,
      dash: this.abilityNodes.dash.button,
      shield: this.abilityNodes.shield.button,
      shockwave: this.abilityNodes.shockwave.button,
    };
  }

  setPhase(
    phase: RunPhase,
    opts?: { swapHeadline?: string; swapLoading?: boolean; grade?: DrillGradeResult },
  ): void {
    const isPlayingOrBonk = phase === 'playing' || phase === 'bonk';
    const showTopBar = phase !== 'title' && phase !== 'finish';

    this.topStrip.classList.toggle('is-hidden', !showTopBar);
    this.controlsArc.classList.toggle('is-hidden', !isPlayingOrBonk);
    this.bonkFlash.classList.toggle('is-visible', phase === 'bonk');

    this.titleOverlay.classList.toggle('is-hidden', phase !== 'title');
    this.swapOverlay.classList.toggle('is-hidden', phase !== 'zone_swap');
    this.gradeModal.classList.toggle('is-hidden', phase !== 'finish');

    if (phase === 'zone_swap') {
      this.swapHeadlineEl.textContent = opts?.swapHeadline ?? 'NEXT ZONE...';
      const loading = opts?.swapLoading ?? true;
      this.swapSpinner.style.display = loading ? 'block' : 'none';
      this.swapSubEl.textContent = loading
        ? 'Timer paused — loading next floor...'
        : 'Timer paused — ready!';
    }

    if (phase === 'finish' && opts?.grade) {
      this.currentGrade = opts.grade;
      const shareUrl =
        typeof window !== 'undefined' && window.location?.host
          ? `${window.location.host}${window.location.pathname === '/' ? '' : window.location.pathname}`
          : undefined;
      renderDrillGradeCanvas(opts.grade, this.gradeCanvas, shareUrl);
    }
  }

  updateTelemetry(snapshot: RunSnapshot, zoneHudTag: string, loadout: AbilityLoadout): void {
    this.zonePill.textContent = zoneHudTag;
    this.timerPill.textContent = formatStopwatch(snapshot.elapsedSec);

    this.updateAbilitySlot(loadout.dash);
    this.updateAbilitySlot(loadout.shield);
    this.updateAbilitySlot(loadout.shockwave);
  }

  updateStick(stick: StickVisualState): void {
    if (!stick.active) {
      this.stickRing.classList.remove('is-active');
      return;
    }
    this.stickRing.classList.add('is-active');
    this.stickRing.style.left = `${stick.originX}px`;
    this.stickRing.style.top = `${stick.originY}px`;
    this.stickKnob.style.transform = `translate(${stick.dx}px, ${stick.dy}px)`;
  }

  showCaption(text: string, tone: 'info' | 'hype' | 'bonk' = 'info'): void {
    if (this.captionTimer !== null) {
      clearTimeout(this.captionTimer);
      this.captionTimer = null;
    }

    this.captionBand.classList.remove('tone-info', 'tone-hype', 'tone-bonk', 'is-visible');
    this.captionBand.classList.add(`tone-${tone}`);
    this.captionBand.textContent = text;
    // Force reflow when re-triggering captions back-to-back.
    void this.captionBand.offsetWidth;
    this.captionBand.classList.add('is-visible');

    this.captionTimer = setTimeout(() => {
      this.captionBand.classList.remove('is-visible');
      this.captionTimer = null;
    }, 2400);
  }

  setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? 'MUTED' : 'SFX';
    this.muteBtn.setAttribute('aria-pressed', String(muted));
  }

  setQualityTier(tier: QualityTier): void {
    this.qualityBtn.textContent = tier === 'high' ? 'HQ' : 'LQ';
    this.qualityBtn.setAttribute('aria-pressed', String(tier === 'low'));
  }

  showFallbackBanner(message: string): void {
    if (this.fallbackTimer !== null) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    this.fallbackBanner.textContent = message;
    this.fallbackBanner.classList.add('is-visible');
    this.fallbackTimer = setTimeout(() => {
      this.fallbackBanner.classList.remove('is-visible');
      this.fallbackTimer = null;
    }, 4500);
  }

  dispose(): void {
    if (this.captionTimer !== null) {
      clearTimeout(this.captionTimer);
      this.captionTimer = null;
    }
    if (this.fallbackTimer !== null) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.copyLabelTimer !== null) {
      clearTimeout(this.copyLabelTimer);
      this.copyLabelTimer = null;
    }
    for (const timer of this.readyTimers.values()) {
      clearTimeout(timer);
    }
    this.readyTimers.clear();

    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups.length = 0;
    this.root.remove();
  }

  private ensureStyles(): void {
    if (this.doc.head.querySelector(`style[${STYLE_ATTR}]`)) {
      return;
    }
    const styleEl = this.doc.createElement('style');
    styleEl.setAttribute(STYLE_ATTR, 'true');
    styleEl.textContent = HUD_CSS;
    this.doc.head.appendChild(styleEl);
  }

  private makeTopButton(label: string, ariaLabel: string, extraClass?: string): HTMLButtonElement {
    const btn = this.doc.createElement('button');
    btn.type = 'button';
    btn.className = extraClass ? `dcp-top-btn ${extraClass}` : 'dcp-top-btn';
    btn.textContent = label;
    btn.setAttribute('aria-label', ariaLabel);
    return btn;
  }

  private createAbilityButton(id: AbilityId): AbilityDomNode {
    const meta = ABILITY_META[id];
    const button = this.doc.createElement('button');
    button.type = 'button';
    button.className = 'dcp-ability-btn is-ready';
    button.dataset.role = id;
    button.dataset.testid = meta.testId;

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = this.doc.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 54 54');
    svg.setAttribute('class', 'dcp-ability-svg');

    const track = this.doc.createElementNS(svgNS, 'circle');
    track.setAttribute('cx', '27');
    track.setAttribute('cy', '27');
    track.setAttribute('r', String(COOLDOWN_RADIUS));
    track.setAttribute('class', 'dcp-ability-track');

    const progress = this.doc.createElementNS(svgNS, 'circle');
    progress.setAttribute('cx', '27');
    progress.setAttribute('cy', '27');
    progress.setAttribute('r', String(COOLDOWN_RADIUS));
    progress.setAttribute('class', 'dcp-ability-progress');
    progress.style.strokeDasharray = `${COOLDOWN_CIRCUMFERENCE}`;
    progress.style.strokeDashoffset = '0';

    svg.append(track, progress);

    const label = this.doc.createElement('span');
    label.className = 'dcp-ability-label';
    label.textContent = meta.shortLabel;

    const cdText = this.doc.createElement('span');
    cdText.className = 'dcp-ability-cd';
    cdText.textContent = '';

    button.append(svg, label, cdText);

    return {
      button,
      progressCircle: progress,
      cdText,
      wasCooling: false,
    };
  }

  private updateAbilitySlot(slot: AbilitySlot): void {
    const node = this.abilityNodes[slot.id];
    const cooling = slot.cooldownRemaining > 0;
    const active = slot.activeRemaining > 0;

    node.button.classList.toggle('is-ready', !cooling);
    node.button.classList.toggle('is-cooling', cooling);
    node.button.classList.toggle('is-active', active);

    if (cooling && slot.cooldownSec > 0) {
      const fraction = Math.min(1, Math.max(0, slot.cooldownRemaining / slot.cooldownSec));
      node.progressCircle.style.strokeDashoffset = `${COOLDOWN_CIRCUMFERENCE * fraction}`;
      node.cdText.textContent = `${slot.cooldownRemaining.toFixed(1)}s`;
    } else {
      node.progressCircle.style.strokeDashoffset = '0';
      node.cdText.textContent = '';
    }

    if (node.wasCooling && !cooling) {
      this.triggerReadyPulse(slot.id, node.button);
    }
    node.wasCooling = cooling;
  }

  private triggerReadyPulse(id: AbilityId, button: HTMLButtonElement): void {
    const prevTimer = this.readyTimers.get(id);
    if (prevTimer !== undefined) {
      clearTimeout(prevTimer);
    }
    button.classList.remove('just-ready');
    void button.offsetWidth;
    button.classList.add('just-ready');
    const timer = setTimeout(() => {
      button.classList.remove('just-ready');
      this.readyTimers.delete(id);
    }, 560);
    this.readyTimers.set(id, timer);
  }

  private bindEvents(): void {
    const on = (el: HTMLElement, event: string, handler: EventListener): void => {
      el.addEventListener(event, handler);
      this.cleanups.push(() => el.removeEventListener(event, handler));
    };

    on(this.playBtn, 'click', () => this.callbacks.onPlay());
    on(this.respawnBtn, 'click', () => this.callbacks.onRespawn());
    on(this.endDrillBtn, 'click', () => this.callbacks.onQuit());
    on(this.muteBtn, 'click', () => this.callbacks.onToggleMute());
    on(this.qualityBtn, 'click', () => this.callbacks.onToggleQuality());
    on(this.playAgainBtn, 'click', () => this.callbacks.onPlayAgain());

    on(this.shareBtn, 'click', () => {
      void this.handleShareClick();
    });
    on(this.downloadPngBtn, 'click', () => {
      void this.handleDownloadClick();
    });
    on(this.copyCaptionBtn, 'click', () => {
      void this.handleCopyClick();
    });
  }

  private async handleShareClick(): Promise<void> {
    if (!this.currentGrade) {
      return;
    }
    try {
      const blob = await canvasToPngBlob(this.gradeCanvas);
      const file = new File([blob], 'duck-cover-parkour-grade.png', { type: 'image/png' });
      const outcome = await executeShareAction(
        file,
        this.currentGrade.captionText,
        this.shareAdapter,
      );
      if (outcome === 'fallback') {
        this.showFallbackBanner(
          'Native share unavailable here — use Download PNG or Copy Caption!',
        );
      }
    } catch {
      this.showFallbackBanner(
        'Could not open share sheet — use Download PNG or Copy Caption!',
      );
    }
  }

  private async handleDownloadClick(): Promise<void> {
    try {
      const blob = await canvasToPngBlob(this.gradeCanvas);
      this.shareAdapter.downloadBlob(blob, 'duck-cover-parkour-grade.png');
    } catch {
      this.showFallbackBanner('Could not export PNG in this browser.');
    }
  }

  private async handleCopyClick(): Promise<void> {
    if (!this.currentGrade) {
      return;
    }
    const copied = await this.shareAdapter.copyText(this.currentGrade.captionText);
    if (copied) {
      if (this.copyLabelTimer !== null) {
        clearTimeout(this.copyLabelTimer);
      }
      this.copyCaptionBtn.textContent = 'Copied!';
      this.copyLabelTimer = setTimeout(() => {
        this.copyCaptionBtn.textContent = 'Copy Caption';
        this.copyLabelTimer = null;
      }, 1800);
    } else {
      this.showFallbackBanner('Clipboard blocked — long-press or Download PNG instead.');
    }
  }
}
