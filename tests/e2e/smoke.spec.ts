import { expect, test, type Page } from '@playwright/test';

interface DebugState {
  phase: string;
  zone: number;
  tier: 'high' | 'low';
  drawCalls: number;
  triangles: number;
  bonks: number;
  elapsedSec: number;
}

const TIER_CAPS: Record<'high' | 'low', { maxDrawCalls: number; maxTriangles: number }> = {
  high: { maxDrawCalls: 110, maxTriangles: 90_000 },
  low: { maxDrawCalls: 60, maxTriangles: 45_000 },
};

async function getDebugState(page: Page): Promise<DebugState> {
  return page.evaluate(() => {
    const handle = window.__DCP_DEBUG__;
    if (!handle) {
      throw new Error('window.__DCP_DEBUG__ is not defined');
    }
    return handle.getState();
  });
}

function assertWithinTierCaps(state: DebugState): void {
  const caps = TIER_CAPS[state.tier];
  expect(caps, `Unexpected tier: ${state.tier}`).toBeDefined();
  expect(state.drawCalls).toBeGreaterThan(0);
  expect(state.drawCalls).toBeLessThanOrEqual(caps.maxDrawCalls);
  expect(state.triangles).toBeGreaterThan(0);
  expect(state.triangles).toBeLessThanOrEqual(caps.maxTriangles);
}

function attachErrorCollectors(page: Page): { consoleErrors: string[]; pageErrors: string[] } {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  return { consoleErrors, pageErrors };
}

test.describe('Portrait mobile E2E (390x844)', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test('runs drill, exercises touch controls, captures screenshots, and renders grade card', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = attachErrorCollectors(page);

    await page.goto('/');

    const canvas = page.locator('#game-canvas');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(0);
    expect(box!.height).toBeGreaterThan(0);

    const playBtn = page.getByTestId('play-btn');
    await expect(playBtn).toBeVisible();
    await playBtn.tap();

    await expect
      .poll(async () => (await getDebugState(page)).phase, {
        message: 'Expected game phase to transition to playing',
      })
      .toBe('playing');

    await page.getByTestId('btn-jump').tap();
    await page.getByTestId('btn-dash').tap();
    await page.getByTestId('btn-shield').tap();
    await page.getByTestId('btn-shockwave').tap();

    const timer = page.getByTestId('hud-timer');
    await expect(timer).toBeVisible();
    await expect(timer).not.toHaveText('00:00.0');

    const playingState = await getDebugState(page);
    console.log('[E2E Portrait Debug]', JSON.stringify(playingState));
    expect(playingState.phase).toBe('playing');
    expect(playingState.elapsedSec).toBeGreaterThan(0);
    assertWithinTierCaps(playingState);

    await page.screenshot({ path: 'test-results/e2e-portrait-playing.png' });

    await page.getByTestId('end-drill-btn').tap();

    const gradeModal = page.getByTestId('grade-modal');
    await expect(gradeModal).toBeVisible();

    const gradeCanvas = page.getByTestId('grade-canvas');
    await expect(gradeCanvas).toBeVisible();
    const pngDataUrlLength = await gradeCanvas.evaluate((el) => {
      if (!(el instanceof HTMLCanvasElement)) {
        return 0;
      }
      return el.toDataURL('image/png').length;
    });
    expect(pngDataUrlLength).toBeGreaterThan(1000);

    await expect(page.getByTestId('download-png-btn')).toBeVisible();
    await expect(page.getByTestId('copy-caption-btn')).toBeVisible();

    await page.screenshot({ path: 'test-results/e2e-grade-card.png' });

    expect(consoleErrors, `Console errors: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join('; ')}`).toEqual([]);
  });
});

test.describe('Desktop E2E (1280x720)', () => {
  test.use({
    viewport: { width: 1280, height: 720 },
    hasTouch: false,
    isMobile: false,
  });

  test('runs drill with keyboard controls and stays within render budgets', async ({ page }) => {
    const { consoleErrors, pageErrors } = attachErrorCollectors(page);

    await page.goto('/');

    const canvas = page.locator('#game-canvas');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(0);
    expect(box!.height).toBeGreaterThan(0);

    await page.getByTestId('play-btn').click();

    await expect
      .poll(async () => (await getDebugState(page)).phase, {
        message: 'Expected game phase to transition to playing',
      })
      .toBe('playing');

    await page.keyboard.press('Space');
    await page.keyboard.press('Digit1');
    await page.keyboard.press('Digit2');
    await page.keyboard.press('Digit3');

    await expect
      .poll(async () => (await getDebugState(page)).elapsedSec, {
        message: 'Expected elapsedSec to advance above 0',
      })
      .toBeGreaterThan(0);

    const desktopState = await getDebugState(page);
    console.log('[E2E Desktop Debug]', JSON.stringify(desktopState));
    expect(desktopState.phase).toBe('playing');
    expect(desktopState.elapsedSec).toBeGreaterThan(0);
    assertWithinTierCaps(desktopState);

    expect(consoleErrors, `Console errors: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join('; ')}`).toEqual([]);
  });
});
