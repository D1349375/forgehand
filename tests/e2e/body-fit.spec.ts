import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { serializeSseEvent, type FitToBodyDetail, type StateChange, type ToolResult } from '../../shared/agent';
import { DEFAULT_PLACEMENT, type FitSummary } from '../../shared/body';
import { demoBraceletModel } from '../../shared/demo-bracelet';
import { ellipsePerimeter } from '../../shared/ellipse';
import { armProfileOf } from '../../shared/fit';
import { resizeRing } from '../../shared/fit-resize';
import { CARD_LONG_MM, CARD_SHORT_MM, CLASS_COLORS, CLEARANCE_PRESETS_MM, DEFAULT_BAND_OFFSET_MM, DEFAULT_THICKNESS_RATIO, MASK_MAX_AGE_MS } from '../../shared/fit-constants';
import type { ModelSpec } from '../../shared/model';
import { hideBody, installFakeBody, showBody, type ShownBody } from './fake-body';
import { colorDistance, countNear, decodePng, meanColor } from './png';

/**
 * Body fit, Task 3 (spec body-fit): the fit panel, the guided wrist measurement, the tape input and the card calibration,
 * with the scripted worker of `fake-body.ts` (synthetic hands and masks, no model download) and a camera that is a square
 * canvas, so the synthetic hand has the same pixels per metre in x and y. Nothing here calls a model service.
 */

declare global {
  interface Window { __fakeCard?: { x: number; y: number }[] | null; __shake?: number }
}

const FRAME = 480;
const PINCH_M = 0.04;

test.beforeEach(async ({ context, page }) => {
  await installFakeBody(context);
  await page.addInitScript(({ size }) => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const context2d = canvas.getContext('2d')!;
      const stream = canvas.captureStream(20);
      const track = stream.getVideoTracks()[0]!;
      const paint = () => {
        if (track.readyState === 'ended') return;
        context2d.fillStyle = '#5a5a5a';
        context2d.fillRect(0, 0, size, size);
        // The tracking frame is mirrored like the display, so a card at frame point x is painted at size - x in the source.
        const card = window.__fakeCard;
        if (card) {
          context2d.fillStyle = '#f2f2f2';
          context2d.beginPath();
          card.forEach((point, index) => (index ? context2d.lineTo(size - point.x, point.y) : context2d.moveTo(size - point.x, point.y)));
          context2d.closePath();
          context2d.fill();
        }
        requestAnimationFrame(paint);
      };
      paint();
      return stream;
    };
  }, { size: FRAME });
});

/** Every request to the local server after fitting started: body fit must make none (R108). */
const apiRequests: string[] = [];

async function openFit(page: Page, query = '', demo: 'concept' | 'bracelet' = 'concept'): Promise<void> {
  await page.goto(`/${query}`);
  // The demo selector next to the demo button (decision 14): the concept device is the default, the smart bracelet the second option.
  if (demo === 'bracelet') await page.getByLabel('示範物件', { exact: true }).selectOption('bracelet');
  await page.getByRole('button', { name: '載入示範模型', exact: true }).click();
  await expect(page.getByTestId('scene-canvas')).toHaveAttribute('data-model-json', /battery/);
  if (demo === 'bracelet') await expect(page.getByTestId('scene-canvas')).toHaveAttribute('data-model-name', '智慧手環');
  await page.getByRole('button', { name: '試戴', exact: true }).click();
  await expect(page.getByTestId('fit-panel')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (document.querySelector('video.camera-video') as HTMLVideoElement | null)?.videoWidth ?? 0)).toBeGreaterThan(0);
  apiRequests.length = 0;
  page.on('request', request => { if (/\/api\//.test(request.url())) apiRequests.push(request.url()); });
}

test.afterEach(() => {
  expect(apiRequests).toEqual([]);
});

/** Shows a right hand with a forearm of `widthMm` and returns what a correct measurement sees. `second` adds the other hand (Task 4). */
async function showArm(page: Page, widthMm: number, extra: { luma?: number; noMask?: boolean; atY?: number; second?: { at: { x: number; y: number }; pinchM: number } } = {}): Promise<ShownBody> {
  const rect = await page.evaluate(() => {
    const box = (document.querySelector('video.camera-video') as HTMLVideoElement).getBoundingClientRect();
    return { left: box.left, top: box.top, width: box.width, height: box.height };
  });
  const { second, atY = 0.4, ...rest } = extra;
  return showBody(page, {
    hands: [{ at: { x: rect.left + rect.width / 2, y: rect.top + rect.height * atY }, pinchM: PINCH_M }, ...(second ? [second] : [])], maskWidthMm: widthMm, ...rest,
  });
}

/** Turns the shown hands about the vertical axis through their wrists, in the image and the world landmarks, like a wrist turned to thumb up. */
async function turnHands(page: Page, degrees: number): Promise<void> {
  await page.evaluate(deg => {
    const state = window.__fakeBody!;
    const cos = Math.cos(deg * Math.PI / 180), sin = Math.sin(deg * Math.PI / 180);
    type Point = { x: number; y: number; z: number };
    state.message = {
      ...state.message,
      hands: (state.message.hands as { points: Point[]; world: Point[] }[]).map(hand => {
        const wrist = hand.points[0]!;
        return {
          ...hand,
          points: hand.points.map(point => ({ ...point, x: wrist.x + (point.x - wrist.x) * cos, z: -(point.x - wrist.x) * sin })),
          world: hand.world.map(point => ({ ...point, x: point.x * cos, z: -point.x * sin })),
        };
      }),
    };
    state.channel.postMessage(state.message);
  }, degrees);
}

const numberIn = (text: string, pattern: RegExp): number => Number(pattern.exec(text)?.[1] ?? Number.NaN);

async function measureWidth(page: Page): Promise<void> {
  await page.getByRole('button', { name: '量寬度' }).click();
  await expect(page.getByTestId('fit-step-width')).toHaveAttribute('data-done', 'true', { timeout: 30_000 });
}

test('step 1 records the width of a palm-facing hand and shows it with its source', async ({ page }) => {
  await openFit(page);
  const panel = page.getByTestId('fit-panel');
  await showArm(page, 58);
  await expect(panel).toHaveAttribute('data-fit-state', 'worn');
  await expect(panel).toHaveAttribute('data-fit-step', 'idle');
  await page.getByRole('button', { name: '量寬度' }).click();
  await expect(panel).toHaveAttribute('data-fit-step', 'width');
  await expect(page.getByTestId('fit-step-status')).toContainText('手掌朝向鏡頭，手腕放鬆，保持不動。');
  const result = page.getByTestId('fit-result');
  await expect(result).toContainText('相機估計', { timeout: 30_000 });
  const text = await result.innerText();
  expect(numberIn(text, /寬 ([\d.]+) mm/)).toBeGreaterThan(56.5);
  expect(numberIn(text, /寬 ([\d.]+) mm/)).toBeLessThan(59.5);
  expect(text).toMatch(/± [\d.]+ mm/);
  expect(text).toContain('厚度依一般比例估計');
  await expect(panel).toHaveAttribute('data-fit-source', 'estimate');
  await expect(panel).toHaveAttribute('data-fit-step', 'idle');
  // The segmenter state of the fake worker reached the panel without a note on screen (it is ready).
  await expect(page.getByText('量測模型無法載入')).toHaveCount(0);
});

test('step 2 with a turned wrist shows the thickness and the circumference', async ({ page }) => {
  await openFit(page);
  const panel = page.getByTestId('fit-panel');
  await showArm(page, 58);
  await measureWidth(page);
  await showArm(page, 39);
  await page.getByRole('button', { name: '量厚度' }).click();
  // The palm still faces the camera, so the step says what to change.
  await expect(page.locator('[data-testid="fit-step-status"] [data-reason="thumb-up"]')).toHaveText('請把手腕轉成拇指朝上');
  await turnHands(page, 90);
  await expect(panel).toHaveAttribute('data-fit-step', 'done', { timeout: 30_000 });
  const text = await page.getByTestId('fit-result').innerText();
  expect(numberIn(text, /厚 ([\d.]+) mm/)).toBeGreaterThan(37.5);
  expect(numberIn(text, /厚 ([\d.]+) mm/)).toBeLessThan(40.5);
  const circumference = numberIn(text, /周長 ([\d.]+) mm/);
  expect(Math.abs(circumference - ellipsePerimeter(29, 19.5))).toBeLessThan(3);
  expect(text).toContain('（相機估計）');
  expect(text).not.toContain('厚度依一般比例估計');
});

test('a hand that moves keeps the step waiting with 請保持不動', async ({ page }) => {
  await openFit(page);
  await showArm(page, 58);
  await page.evaluate(() => {
    const state = window.__fakeBody!;
    const base = state.message.hands as { points: { x: number }[] }[];
    let toggle = 0;
    window.__shake = window.setInterval(() => {
      const dx = toggle++ % 2 ? 0.06 : -0.06;
      state.message = { ...state.message, hands: base.map(hand => ({ ...hand, points: hand.points.map(point => ({ ...point, x: point.x + dx })) })) };
      state.channel.postMessage(state.message);
    }, 70);
  });
  await page.getByRole('button', { name: '量寬度' }).click();
  const reason = page.locator('[data-testid="fit-step-status"] [data-reason="still"]');
  await expect(reason).toHaveText('請保持不動');
  await expect(page.getByTestId('fit-step-width')).toHaveAttribute('data-done', 'false');
  // Held still again, the same step completes.
  await page.evaluate(() => {
    window.clearInterval(window.__shake);
    const state = window.__fakeBody!;
    state.message = { ...state.message, hands: (state.message.hands as { points: { x: number }[] }[]).map(hand => ({ ...hand, points: hand.points.map(point => ({ ...point, x: point.x + 0 })) })) };
  });
  await showArm(page, 58);
  await expect(page.getByTestId('fit-step-width')).toHaveAttribute('data-done', 'true', { timeout: 30_000 });
});

test('a typed tape value becomes the source, with the error line of the camera against it', async ({ page }) => {
  await openFit(page);
  const panel = page.getByTestId('fit-panel');
  await showArm(page, 58);
  await measureWidth(page);
  const field = page.getByTestId('fit-tape-circumferenceMm');
  await field.fill('165');
  await field.press('Enter');
  await expect(panel).toHaveAttribute('data-fit-source', 'tape');
  await expect(page.getByTestId('fit-result')).toContainText('165 mm（捲尺）');
  const error = page.getByTestId('fit-camera-error');
  await expect(error).toHaveText(/^相機估計 [\d.]+ mm，捲尺 165 mm，相機偏小 [\d.]+ mm（[\d.]+%）$/);
  await page.getByTestId('fit-panel').screenshot({ path: 'artifacts/local/body-fit-task3-panel.png' });
  // Clearing the tape value goes back to the camera.
  await page.getByRole('button', { name: '清除捲尺值' }).click();
  await expect(panel).toHaveAttribute('data-fit-source', 'estimate');
  await expect(error).toHaveCount(0);
});

test('refuses tape values outside their range and reads centimetres', async ({ page }) => {
  await openFit(page);
  const panel = page.getByTestId('fit-panel');
  const circumference = page.getByTestId('fit-tape-circumferenceMm');
  await circumference.fill('50');
  await circumference.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: '請輸入 100–300 mm 之間的數值。' })).toBeVisible();
  await expect(circumference).toHaveAttribute('aria-invalid', 'true');
  await expect(panel).toHaveAttribute('data-fit-source', 'estimate');
  const width = page.getByTestId('fit-tape-widthMm');
  await width.fill('20');
  await width.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: '請輸入 30–120 mm 之間的數值。' })).toBeVisible();
  await expect(panel).toHaveAttribute('data-fit-source', 'estimate');
  // A valid value clears its message; the unit switch reads centimetres.
  await circumference.fill('16.5');
  await page.getByLabel('單位').selectOption('cm');
  await circumference.fill('16.5');
  await circumference.press('Enter');
  await expect(panel).toHaveAttribute('data-fit-source', 'tape');
  await expect(page.getByTestId('fit-result')).toContainText('165 mm（捲尺）');
  await expect(circumference).toHaveAttribute('aria-invalid', 'false');
  // Tape alone: the thickness comes from the usual ratio and says so.
  await expect(page.getByTestId('fit-result')).toContainText('厚度依一般比例估計');
});

/** The corners of a card, `scale` times the size the guide expects, centred on the guide, along the arm (frame pixels). */
function cardAt(shown: ShownBody, scale: number, longScale = scale): { x: number; y: number }[] {
  const { mmPerPx, wristPx, distal } = shown;
  const centre = { x: wristPx!.x - distal!.x * DEFAULT_BAND_OFFSET_MM / mmPerPx!, y: wristPx!.y - distal!.y * DEFAULT_BAND_OFFSET_MM / mmPerPx! };
  const across = { x: -distal!.y, y: distal!.x };
  const long = CARD_LONG_MM / mmPerPx! * longScale / 2;
  const short = CARD_SHORT_MM / mmPerPx! * scale / 2;
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => ({
    x: centre.x + distal!.x * a * long + across.x * b * short, y: centre.y + distal!.y * a * long + across.y * b * short,
  }));
}

test('the card guide freezes the frame, finds the card, takes keyboard edge moves, and calibrates', async ({ page }) => {
  await openFit(page);
  const panel = page.getByTestId('fit-panel');
  const shown = await showArm(page, 58);
  await expect(panel).toHaveAttribute('data-fit-state', 'worn');
  // A card 4 % smaller than the guide expects, so the camera estimate was too small.
  await page.evaluate(corners => { window.__fakeCard = corners; }, cardAt(shown, 0.96));
  await page.getByRole('button', { name: '開始校正' }).click();
  const guide = page.getByTestId('card-guide');
  await expect(guide).toBeVisible();
  await expect(guide).toHaveAttribute('data-phase', 'aiming');
  await expect(panel).toHaveAttribute('data-fit-step', 'card');
  // The hand stays still for a second: the frame freezes and the edges are found by themselves.
  const frozen = page.getByTestId('card-frozen');
  await expect(frozen).toBeVisible({ timeout: 20_000 });
  await expect(frozen).toHaveAttribute('data-found', 'true');
  await expect(page.getByTestId('card-no-edges')).toHaveCount(0);
  // Retake unfreezes and aims again, then it freezes once more.
  await page.getByRole('button', { name: '重拍', exact: true }).click();
  await expect(guide).toHaveAttribute('data-phase', 'aiming');
  await expect(frozen).toBeVisible({ timeout: 20_000 });
  // The four edges are keyboard sliders; the arrow along an edge's normal moves it by 1 px and the opposite arrow moves it back.
  const edge = page.getByRole('slider', { name: '卡片右緣' });
  await edge.focus();
  const readEdge = async () => Number(await edge.getAttribute('aria-valuenow'));
  const start = await readEdge();
  let moved = 0;
  for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown']) {
    const before = await readEdge();
    await page.keyboard.press(key);
    moved += Math.abs(await readEdge() - before);
  }
  expect(moved).toBeCloseTo(2, 5);
  expect(await readEdge()).toBeCloseTo(start, 5);
  for (const name of ['卡片左緣', '卡片上緣', '卡片下緣']) await expect(page.getByRole('slider', { name })).toBeVisible();
  await page.getByRole('button', { name: '確認', exact: true }).click();
  await expect(guide).toHaveCount(0);
  await expect(panel).toHaveAttribute('data-fit-source', 'card');
  await expect(page.getByTestId('fit-calibration')).toContainText(/校正完成：相機估計原本(偏大|偏小) \d+%。|校正完成：相機估計與卡片相符。/);
  // The card made the estimate bigger or smaller by a few percent, never absurdly.
  const percent = Number(/(\d+)%/.exec(await page.getByTestId('fit-calibration').innerText())?.[1] ?? 0);
  expect(percent).toBeLessThan(15);
  // Clearing the calibration returns to the camera estimate.
  await page.getByRole('button', { name: '清除校正' }).click();
  await expect(panel).toHaveAttribute('data-fit-source', 'estimate');
});

test('measuring after a calibration reports the card as the source of the camera lengths', async ({ page }) => {
  await openFit(page);
  const panel = page.getByTestId('fit-panel');
  const shown = await showArm(page, 58);
  await page.evaluate(corners => { window.__fakeCard = corners; }, cardAt(shown, 0.96));
  await page.getByRole('button', { name: '開始校正' }).click();
  await expect(page.getByTestId('card-frozen')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '確認', exact: true }).click();
  await page.evaluate(() => { window.__fakeCard = null; });
  await measureWidth(page);
  await expect(panel).toHaveAttribute('data-fit-source', 'card');
  await expect(page.getByTestId('fit-result')).toContainText('（卡片校正）');
});

test('cancelling the calibration leaves the source unchanged, and a card of the wrong shape is refused', async ({ page }) => {
  await openFit(page);
  const panel = page.getByTestId('fit-panel');
  const shown = await showArm(page, 58);
  // A card a fifth too short along the arm: its edges are found, but its aspect ratio is not a card's.
  await page.evaluate(corners => { window.__fakeCard = corners; }, cardAt(shown, 1, 0.8));
  await page.getByRole('button', { name: '開始校正' }).click();
  await expect(page.getByTestId('card-frozen')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '確認', exact: true }).click();
  await expect(page.getByTestId('card-rejected')).toHaveText('卡片尺寸量起來不合理，請讓卡片平貼並正對鏡頭後重拍。');
  await expect(panel).toHaveAttribute('data-fit-source', 'estimate');
  await page.getByRole('button', { name: '取消校正' }).click();
  await expect(page.getByTestId('card-guide')).toHaveCount(0);
  await expect(panel).toHaveAttribute('data-fit-source', 'estimate');
  await expect(page.getByTestId('fit-calibration')).toHaveCount(0);
});

test('without a card in the picture the guide says the edges were not found and keeps them on the guide line', async ({ page }) => {
  await openFit(page);
  await showArm(page, 58);
  await page.getByRole('button', { name: '開始校正' }).click();
  await expect(page.getByTestId('card-frozen')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('card-frozen')).toHaveAttribute('data-found', 'false');
  await expect(page.getByTestId('card-no-edges')).toHaveText('沒有自動找到卡片邊緣，請手動拖曳四條邊對齊卡片。');
  // The guide sits at the expected card size, so confirming gives a plausible factor.
  await page.getByRole('button', { name: '確認', exact: true }).click();
  await expect(page.getByTestId('fit-panel')).toHaveAttribute('data-fit-source', 'card');
});

test('the panel and the steps switch to English with the language switch', async ({ page }) => {
  // Until english-ui turns English on, the switch shows only with a lang parameter.
  await openFit(page, '?lang=zh-TW');
  const panel = page.getByTestId('fit-panel');
  await page.getByRole('button', { name: 'English', exact: true }).click();
  // Switching the language asks the local server for its status again; that is not body fit.
  await page.waitForTimeout(500);
  apiRequests.length = 0;
  await showArm(page, 58);
  await page.getByRole('button', { name: 'Measure width' }).click();
  await expect(page.getByTestId('fit-result')).toContainText('(Camera estimate)', { timeout: 30_000 });
  await expect(page.getByTestId('fit-result')).toContainText('Thickness assumed from a typical ratio');
  await expect(panel.getByRole('heading', { name: 'Try-on and measuring' })).toBeVisible();
  for (const section of ['fit-source', 'fit-measure', 'fit-card', 'fit-tape', 'fit-clearance', 'fit-wear', 'fit-placement', 'fit-numbers']) {
    await expect(page.getByTestId(section)).not.toContainText(/[\u4e00-\u9fff]/);
  }
  // The status line is English; the stats after it keep their format until english-ui moves them (arm-try-on.spec.ts asserts it).
  await expect(page.getByTestId('try-on-status')).toContainText('Worn. Try turning your palm or moving your forearm.');
});

// ---------------------------------------------------------------------------
// Task 4: wearing any object, adjusting by hand, the fit map

/** A point of the camera frame (the pixels of the frame message) in client pixels, through the cover mapping of the video element. */
async function frameToClient(page: Page, point: { x: number; y: number }, frame: { width: number; height: number }): Promise<{ x: number; y: number; scale: number }> {
  return page.evaluate(({ point, frame }) => {
    const rect = (document.querySelector('video.camera-video') as HTMLVideoElement).getBoundingClientRect();
    const scale = Math.max(rect.width / frame.width, rect.height / frame.height);
    return { x: rect.left + (rect.width - frame.width * scale) / 2 + point.x * scale, y: rect.top + (rect.height - frame.height * scale) / 2 + point.y * scale, scale };
  }, { point, frame });
}

async function typeTape(page: Page, mm: number): Promise<void> {
  const field = page.getByTestId('fit-tape-circumferenceMm');
  await field.fill(String(mm));
  await field.press('Enter');
}

const summaryOf = async (page: Page) => JSON.parse(await page.getByTestId('fit-panel').getAttribute('data-fit-summary') ?? 'null') as { state: string; minGap: { mm: number }; classes: string; innerMm: number | null } | null;
const canvasOf = (page: Page) => page.getByTestId('scene-canvas');

test('wearing the demo bracelet shows it on the wrist, hides it on the stage, and brings it back after 結束試戴', async ({ page }) => {
  await openFit(page, '', 'bracelet');
  const canvas = canvasOf(page);
  const panel = page.getByTestId('fit-panel');
  const id = await canvas.getAttribute('data-active-object-id');
  expect(id).toBeTruthy();
  await showArm(page, 58);
  await expect(panel).toHaveAttribute('data-fit-state', 'worn');
  await expect(canvas).toHaveAttribute('data-fit-worn', id!);
  await expect(canvas).toHaveAttribute('data-stage-hidden', id!);
  await expect(canvas).toHaveAttribute('data-arm-preview', 'visible');
  await expect(page.getByTestId('fit-object')).toHaveText('智慧手環');
  await expect(page.getByTestId('try-on-status')).toContainText('已戴上。試著翻掌或移動前臂。');
  await expect(page.getByRole('button', { name: '復原' })).toBeDisabled();
  // The fitting is session state: the toggle is a pressed button, and the workspace is as it was.
  const model = await canvas.getAttribute('data-model-json');
  await page.getByRole('button', { name: '結束試戴', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-fit-worn', '');
  await expect(canvas).toHaveAttribute('data-stage-hidden', '');
  await expect(canvas).toHaveAttribute('data-model-json', model!);
  await expect(page.getByRole('button', { name: '試戴', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: '復原' })).toBeDisabled();
});

test('the worn side, the demo selector and no object: the state is worn only while an object is really worn', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '試戴', exact: true }).click();
  await expect(page.getByTestId('fit-panel')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (document.querySelector('video.camera-video') as HTMLVideoElement | null)?.videoWidth ?? 0)).toBeGreaterThan(0);
  const panel = page.getByTestId('fit-panel');
  await showArm(page, 58);
  // The arm is tracked, but nothing is worn.
  await expect(page.getByTestId('try-on-status')).toHaveAttribute('data-state', 'tracking');
  await expect(panel).toHaveAttribute('data-fit-state', 'searching');
  await expect(panel).not.toHaveAttribute('data-fit-summary', /.+/);
  await expect(canvasOf(page)).toHaveAttribute('data-fit-worn', '');
  await expect(page.getByTestId('fit-numbers')).toContainText('請先建立或載入一個物件。');
  // The user loads the bracelet while fitting: it is worn from then on.
  await page.getByLabel('示範物件', { exact: true }).selectOption('bracelet');
  // The empty-scene button is hidden while fitting; the demo link in the prompt panel stays.
  await page.getByRole('button', { name: /^載入示範模型/ }).click();
  await expect(panel).toHaveAttribute('data-fit-state', 'worn');
  await expect(page.getByTestId('fit-object')).toHaveText('智慧手環');
  await expect(canvasOf(page)).not.toHaveAttribute('data-fit-worn', '');
  // The side is shown, and the user can fix it (R31).
  await expect(page.getByTestId('fit-side')).toHaveText(/左手|右手/);
  await page.getByRole('button', { name: '戴在左手', exact: true }).click();
  await expect(page.getByRole('button', { name: '戴在左手', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fit-side')).toHaveText('左手');
  await page.getByRole('button', { name: '自動偵測', exact: true }).click();
  await expect(page.getByRole('button', { name: '自動偵測', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('the number fields move the placement and change the fit summary, with no workspace change', async ({ page }) => {
  await openFit(page, '', 'bracelet');
  const panel = page.getByTestId('fit-panel');
  await showArm(page, 58);
  await expect(panel).toHaveAttribute('data-fit-state', 'worn');
  // Before any measurement there is no map and no summary (R54 notice).
  await expect(page.getByTestId('fit-not-measured')).toHaveText('尚未量測手腕');
  await expect(panel).not.toHaveAttribute('data-fit-summary', /.+/);
  await typeTape(page, 150);
  await expect.poll(() => summaryOf(page)).not.toBeNull();
  const before = await summaryOf(page);
  const slide = page.getByTestId('fit-placement-input-slideMm');
  await slide.fill('25');
  await slide.press('Enter');
  await expect(slide).toHaveValue('25');
  await expect.poll(async () => JSON.stringify(await summaryOf(page))).not.toBe(JSON.stringify(before));
  await page.getByRole('button', { name: '位置 增加', exact: true }).click();
  await expect(slide).toHaveValue('26');
  const tilt = page.getByTestId('fit-placement-input-tiltDeg');
  await tilt.fill('12');
  await tilt.press('Enter');
  await expect(tilt).toHaveValue('12');
  const roll = page.getByTestId('fit-placement-input-rollDeg');
  await roll.fill('90');
  await roll.press('Enter');
  await expect(roll).toHaveValue('90');
  // A value beyond its range is brought into the range (R35).
  await slide.fill('500');
  await slide.press('Enter');
  await expect(slide).toHaveValue('60');
  await page.getByRole('button', { name: '回到預設位置', exact: true }).click();
  await expect(slide).toHaveValue('0');
  await expect(tilt).toHaveValue('0');
  await expect(roll).toHaveValue('0');
  // No placement change is an undo step (R3, R36).
  await expect(page.getByRole('button', { name: '復原' })).toBeDisabled();
});

test('a second hand that pinches near the object and moves along the arm changes 位置 by about the millimetres moved', async ({ page }) => {
  await openFit(page, '', 'bracelet');
  const panel = page.getByTestId('fit-panel');
  const shown = await showArm(page, 58);
  await expect(panel).toHaveAttribute('data-fit-state', 'worn');
  const slide = page.getByTestId('fit-placement-input-slideMm');
  const read = async () => Number(await slide.inputValue());
  expect(await read()).toBe(0);
  // The band's centre: 20 mm from the wrist, toward the elbow, which is opposite the hand's direction.
  const centreFrame = {
    x: shown.wristPx!.x - shown.distal!.x * DEFAULT_BAND_OFFSET_MM / shown.mmPerPx!,
    y: shown.wristPx!.y - shown.distal!.y * DEFAULT_BAND_OFFSET_MM / shown.mmPerPx!,
  };
  const centre = await frameToClient(page, centreFrame, shown.frame);
  const towardElbow = { x: -shown.distal!.x, y: -shown.distal!.y };
  const grab = { x: centre.x + 10, y: centre.y + 6 };
  // The pinch closes within reach of the object and stays there for a moment.
  for (let i = 0; i < 6; i++) { await showArm(page, 58, { second: { at: grab, pinchM: 0.01 } }); await page.waitForTimeout(110); }
  // 70 client pixels toward the elbow, in steps.
  const moved = 70;
  for (let step = 1; step <= 7; step++) {
    await showArm(page, 58, { second: { at: { x: grab.x + towardElbow.x * moved * step / 7, y: grab.y + towardElbow.y * moved * step / 7 }, pinchM: 0.01 } });
    await page.waitForTimeout(110);
  }
  const final = { x: grab.x + towardElbow.x * moved, y: grab.y + towardElbow.y * moved };
  // Keep the pinching hand in view while waiting: a hand that stops being sent is a lost hand, which ends the drag and hides the badge.
  await expect.poll(async () => { await showArm(page, 58, { second: { at: final, pinchM: 0.01 } }); return page.getByTestId('fit-adjust-badge').isVisible(); }, { timeout: 20_000, intervals: [150] })
    .toBe(true);
  await expect(page.getByTestId('fit-adjust-badge')).toContainText('調整位置');
  const expectedMm = moved / centre.scale * shown.mmPerPx!;
  expect(expectedMm).toBeGreaterThan(8);
  // The hand rests at its final place until the filtered cursor has caught up.
  await expect.poll(async () => { await showArm(page, 58, { second: { at: final, pinchM: 0.01 } }); return read(); }, { timeout: 20_000, intervals: [150] })
    .toBeGreaterThan(expectedMm * 0.8);
  const slid = await read();
  expect(slid).toBeGreaterThan(expectedMm * 0.8);
  expect(slid).toBeLessThan(expectedMm * 1.2 + 2);
  // The fingers open: the value stays, the badge goes, and the anchor never moved with the other hand.
  for (let i = 0; i < 6; i++) { await showArm(page, 58, { second: { at: final, pinchM: 0.1 } }); await page.waitForTimeout(110); }
  await expect(page.getByTestId('fit-adjust-badge')).toBeHidden();
  expect(Math.abs(await read() - slid)).toBeLessThan(1.5);
  await expect(panel).toHaveAttribute('data-fit-state', 'worn');
  await expect(page.getByRole('button', { name: '復原' })).toBeDisabled();
});

test('a tape value of 150 mm shows 偏鬆 and 200 mm shows 壓迫 with the demo bracelet, and the passage step is for a closed ring only', async ({ page }) => {
  await openFit(page, '', 'bracelet');
  const panel = page.getByTestId('fit-panel');
  await showArm(page, 58);
  await typeTape(page, 150);
  await expect(page.getByTestId('fit-state-label')).toContainText('偏鬆');
  await expect(page.getByTestId('fit-state-label')).toHaveAttribute('data-state', 'loose');
  expect((await summaryOf(page))!.state).toBe('loose');
  // The numbers carry their source (R8), and the dial lists the same ranges as text (R56).
  await expect(page.getByTestId('fit-lines')).toContainText('（捲尺）');
  await expect(page.getByTestId('fit-lines')).toContainText('偏鬆：');
  await expect(page.getByTestId('fit-dial')).toBeVisible();
  await typeTape(page, 200);
  await expect(page.getByTestId('fit-state-label')).toContainText('壓迫');
  await expect(page.getByTestId('fit-state-label')).toHaveAttribute('data-state', 'presses');
  await expect(page.getByTestId('fit-lines')).toContainText('壓迫：');
  expect((await summaryOf(page))!.state).toBe('presses');
  // The bracelet is a closed ring, so the hand's width at the knuckles is asked for (R21, R47); a clasp or an opening makes the step needless.
  await expect(page.getByTestId('fit-step-passage')).toBeVisible();
  await page.getByRole('button', { name: '有扣環或可打開', exact: true }).click();
  await expect(page.getByTestId('fit-step-passage')).toHaveCount(0);
  await expect(page.getByTestId('fit-passage-skipped')).toHaveText('這個物件不是封閉的手環，不需要這一步。');
  await expect(panel).toHaveAttribute('data-fit-state', 'worn');
  await page.getByRole('button', { name: '封閉', exact: true }).click();
  await expect(page.getByTestId('fit-step-passage')).toBeVisible();
});

test('the worn bracelet with its fit map and the panel numbers (screenshot)', async ({ page }) => {
  await openFit(page, '', 'bracelet');
  await showArm(page, 58);
  await typeTape(page, 154);
  await expect(page.getByTestId('fit-state-label')).toBeVisible();
  await expect(canvasOf(page)).toHaveAttribute('data-arm-preview', 'visible');
  await page.waitForTimeout(1500);
  await page.getByTestId('fit-panel').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'artifacts/local/body-fit-task4-worn.png' });
  await page.getByTestId('viewport').screenshot({ path: 'artifacts/local/body-fit-task4-worn-viewport.png' });
  await page.getByTestId('fit-numbers').screenshot({ path: 'artifacts/local/body-fit-task4-numbers.png' });
});

test('?fit=debug shows the debug line and ?fit=record offers the recorder', async ({ page }) => {
  await openFit(page, '?fit=debug', 'bracelet');
  await showArm(page, 58);
  await expect(page.getByTestId('fit-debug-line')).toContainText('追蹤', { timeout: 20_000 });
  await expect(page.getByRole('button', { name: '開始記錄' })).toHaveCount(0);
});

test('?fit=record offers the landmark recorder, which downloads a file the user starts', async ({ page }) => {
  await openFit(page, '?fit=record', 'bracelet');
  await showArm(page, 58);
  await page.getByRole('button', { name: '開始記錄', exact: true }).click();
  await expect(page.getByTestId('fit-debug')).toContainText('記錄中');
  await page.waitForTimeout(1200);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '停止並下載', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^forgehand-fit-recording-\d{8}-\d{4}\.json$/);
});

// ---------------------------------------------------------------------------
// Task 5: looks worn: occlusion by the real arm, contact shadow, light from the video

const hexColor = (value: string): [number, number, number] => [parseInt(value.slice(1, 3), 16), parseInt(value.slice(3, 5), 16), parseInt(value.slice(5, 7), 16)];

/** Opens the page with a model that a routed design returns (no model call), then starts fitting. */
async function openCustom(page: Page, model: ModelSpec, query = ''): Promise<void> {
  await page.route('**/api/status', route => route.fulfill({ json: { configured: true, provider: 'codex', model: 'test-double-not-a-real-model' } }));
  await page.route('**/api/generate', route => route.fulfill({ json: {
    design: { status: 'ready', explanation: 'test double', model }, source: 'codex', model: 'test-double-not-a-real-model', elapsedMs: 5,
    requestId: route.request().postDataJSON().requestId,
  } }));
  await page.goto(`/${query}`);
  await page.getByLabel('物件描述', { exact: true }).fill('a bracelet with a big red case');
  await page.getByRole('button', { name: '生成 3D 草案', exact: true }).click();
  await expect(page.getByTestId('scene-canvas')).toHaveAttribute('data-model-name', model.name);
  await page.getByRole('button', { name: '試戴', exact: true }).click();
  await expect(page.getByTestId('fit-panel')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (document.querySelector('video.camera-video') as HTMLVideoElement | null)?.videoWidth ?? 0)).toBeGreaterThan(0);
  apiRequests.length = 0;
  page.on('request', request => { if (/\/api\//.test(request.url())) apiRequests.push(request.url()); });
}

/** The demo bracelet with a large red case (50 x 42 mm, so it reaches 12 mm past the band on both sides): its far side is easy to tell from its ghost. */
function redCaseBracelet(): ModelSpec {
  const model = structuredClone(demoBraceletModel());
  model.name = 'Task 5 pixel check';
  const box = model.parts.find(part => part.id === 'case')!;
  box.dimensions = { x: 0.05, y: 0.042, z: 0.011 };
  box.color = '#ff3b30';
  return model;
}

/** Client pixels of a point of the arm: `across` mm across the forearm and `along` mm from the band centre toward the elbow. */
async function armPoints(page: Page, shown: ShownBody): Promise<{ at: (across: number, along: number) => { x: number; y: number }; pxPerMm: number }> {
  const centreFrame = {
    x: shown.wristPx!.x - shown.distal!.x * DEFAULT_BAND_OFFSET_MM / shown.mmPerPx!,
    y: shown.wristPx!.y - shown.distal!.y * DEFAULT_BAND_OFFSET_MM / shown.mmPerPx!,
  };
  const centre = await frameToClient(page, centreFrame, shown.frame);
  const pxPerMm = centre.scale / shown.mmPerPx!;
  const elbow = { x: -shown.distal!.x, y: -shown.distal!.y };
  const side = { x: -elbow.y, y: elbow.x };
  return { pxPerMm, at: (across, along) => ({ x: centre.x + (side.x * across + elbow.x * along) * pxPerMm, y: centre.y + (side.y * across + elbow.y * along) * pxPerMm }) };
}

const readNumber = async (page: Page, name: string): Promise<number> => Number(await canvasOf(page).getAttribute(name));

test('with a mask the occlusion is mask and the shadow is on; without masks for 1.5 s it is the stand-in alone; the mask comes back', async ({ page }) => {
  await openFit(page, '', 'bracelet');
  const canvas = canvasOf(page);
  await showArm(page, 58);
  await expect(canvas).toHaveAttribute('data-fit-occlusion', 'mask');
  await expect(canvas).toHaveAttribute('data-fit-shadow', 'on');
  // The mask in use is fresh: the debug numbers of the scene are written twice a second.
  await expect.poll(() => readNumber(page, 'data-fit-mask-age')).toBeLessThan(MASK_MAX_AGE_MS);
  // Hands without masks: the last mask is used until it is 1.5 s old, then the stand-in alone hides the far side.
  await showArm(page, 58, { noMask: true });
  await expect.poll(() => canvas.getAttribute('data-fit-occlusion'), { timeout: MASK_MAX_AGE_MS + 6000 }).toBe('proxy');
  await expect(canvas).toHaveAttribute('data-fit-shadow', 'on');
  await showArm(page, 58);
  await expect(canvas).toHaveAttribute('data-fit-occlusion', 'mask');
  // Taking the object off turns all three off.
  await page.getByRole('button', { name: '結束試戴', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-fit-occlusion', 'off');
  await expect(canvas).toHaveAttribute('data-fit-shadow', 'off');
});

test('a segmenter that cannot load leaves the stand-in alone, with the shadow still on', async ({ context, page }) => {
  await installFakeBody(context, { segmenter: 'error' });
  await openFit(page, '', 'bracelet');
  await showArm(page, 58);
  await expect(page.getByTestId('fit-panel')).toHaveAttribute('data-fit-state', 'worn');
  await expect(canvasOf(page)).toHaveAttribute('data-fit-occlusion', 'proxy');
  await expect(canvasOf(page)).toHaveAttribute('data-fit-shadow', 'on');
});

test('the light follows the luma of the video: 0.2 lowers it toward 0.44, and a bright picture raises it', async ({ page }) => {
  await openFit(page, '', 'bracelet');
  const canvas = canvasOf(page);
  await showArm(page, 58, { luma: 0.45 });
  await expect(canvas).toHaveAttribute('data-fit-light', '1.00');
  await showArm(page, 58, { luma: 0.2 });
  // The luma travels with the mask request, which comes every 0.7 to 1.2 s on the test machine, so within 2 s the factor has started down (the filter's 0.5 s time constant does the rest).
  await expect.poll(() => readNumber(page, 'data-fit-light'), { timeout: 2000, intervals: [100] }).toBeLessThan(0.9);
  await expect.poll(() => readNumber(page, 'data-fit-light'), { timeout: 6000, intervals: [100] }).toBeLessThan(0.48);
  expect(await readNumber(page, 'data-fit-light')).toBeGreaterThan(0.4);
  await showArm(page, 58, { luma: 0.9 });
  await expect.poll(() => readNumber(page, 'data-fit-light'), { timeout: 8000, intervals: [100] }).toBeGreaterThan(1.5);
  expect(await readNumber(page, 'data-fit-light')).toBeLessThanOrEqual(1.6);
});

/**
 * Design 12.2: the far side of the ring where the mask shows the arm is only a ghost, and where it does not it is drawn at full colour.
 * The red case is turned to the far side (roll 180). The forearm mask is 14 mm wide while the case is 50 mm wide, and the case reaches 12 mm
 * past the band, so beside the band there are far-side case pixels both inside the mask (across 0 to 3 mm) and outside it (14 to 17 mm).
 */
async function farSideColors(page: Page, query: string, tag: string) {
  await openCustom(page, redCaseBracelet(), query);
  const canvas = canvasOf(page);
  // Higher in the picture than the other cases: the full-screen window puts the status bar and the tray over the lowest 250 px, and the pixels read here must be the picture's.
  const shown = await showArm(page, 14, { atY: 0.25 });
  await expect(page.getByTestId('fit-panel')).toHaveAttribute('data-fit-state', 'worn');
  const roll = page.getByTestId('fit-placement-input-rollDeg');
  await roll.fill('180');
  await roll.press('Enter');
  // A half turn wraps to -180 (R35).
  await expect(roll).toHaveValue('-180');
  await expect(canvas).toHaveAttribute('data-fit-occlusion', 'mask');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1500);
  await expect(canvas).toHaveAttribute('data-fit-occlusion', 'mask');
  const { at, pxPerMm } = await armPoints(page, shown);
  const centre = at(0, 0);
  const clip = { x: Math.max(0, Math.round(centre.x - 190)), y: Math.max(0, Math.round(centre.y - 150)), width: 380, height: 330 };
  const png = await page.screenshot({ clip });
  mkdirSync('artifacts/local', { recursive: true });
  writeFileSync(`artifacts/local/body-fit-task5-${tag}.png`, png);
  await page.getByTestId('viewport').screenshot({ path: `artifacts/local/body-fit-task5-${tag}-viewport.png` });
  const image = decodePng(png);
  const read = (across: number, along: number) => { const p = at(across, along); return meanColor(image, p.x - clip.x, p.y - clip.y, 1); };
  // The picture behind, on the same row: the arm's stand-in and the object are not there.
  const background = [read(60, 14), read(-60, 14)].map(c => c.map(v => v / 2)).reduce((a, c) => a.map((v, i) => v + c[i]!), [0, 0, 0]);
  const distance = (across: number, along: number) => colorDistance(read(across, along), background);
  const inside = [0, 3, -3].map(a => distance(a, 14));
  const outside = [14, -14, 17, -17].map(a => distance(a, 14));
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
  const result = { inside: median(inside), outside: median(outside), background, pxPerMm, details: { inside, outside } };
  console.log(`far-side pixels (${tag}): colour distance from the picture behind, inside the mask ${result.inside.toFixed(1)}, outside ${result.outside.toFixed(1)}`);
  return result;
}

test('pixel check: the far side is a ghost where the arm mask is and full colour outside it', async ({ page }) => {
  const result = await farSideColors(page, '', 'occlusion-mask');
  // Outside the mask the red case is at full colour, far from the picture behind it.
  expect(result.outside).toBeGreaterThan(80);
  // Inside the mask only the ghost (0.3 of the colour, a little darker with the shadow) shows: clearly something, and well below full colour.
  expect(result.inside).toBeGreaterThan(12);
  expect(result.inside).toBeLessThan(0.6 * result.outside);
});

test('pixel check with ?armBack=0: no ghost, so the case is gone where the mask is and still full colour outside it', async ({ page }) => {
  const result = await farSideColors(page, '?armBack=0', 'occlusion-armback0');
  expect(result.outside).toBeGreaterThan(80);
  // Only the soft shadow is left inside the mask.
  expect(result.inside).toBeLessThan(0.3 * result.outside);
});

test('the fit map is visible from the front on the worn demo bracelet with a tape value of 154 mm (screenshot)', async ({ page }) => {
  await openFit(page, '', 'bracelet');
  const shown = await showArm(page, 58);
  await typeTape(page, 154);
  await expect(page.getByTestId('fit-state-label')).toBeVisible();
  await expect(canvasOf(page)).toHaveAttribute('data-arm-preview', 'visible');
  await expect(canvasOf(page)).toHaveAttribute('data-fit-occlusion', 'mask');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1500);
  const { at } = await armPoints(page, shown);
  const centre = at(0, 0);
  const clip = { x: Math.max(0, Math.round(centre.x - 120)), y: Math.max(0, Math.round(centre.y - 90)), width: 240, height: 180 };
  const png = await page.screenshot({ clip });
  mkdirSync('artifacts/local', { recursive: true });
  writeFileSync('artifacts/local/body-fit-task5-fitmap-front.png', png);
  await page.getByTestId('viewport').screenshot({ path: 'artifacts/local/body-fit-task5-fitmap-front-viewport.png' });
  const count = (file: Buffer, hex: string) => countNear(decodePng(file), hexColor(hex), 40);
  // 154 mm on this bracelet: the strips beside the band edges are green where the camera sees them (the amber face is behind the case).
  const green = count(png, CLASS_COLORS.fits);
  console.log(`fit map pixels in the clip at 154 mm: green ${green}`);
  expect(green).toBeGreaterThan(8);
  // The same strips turn vermilion on a thick wrist and amber on a thin one, with the colours of the fit classes.
  for (const [tape, hex, name] of [[200, CLASS_COLORS.presses, 'presses'], [125, CLASS_COLORS.loose, 'loose']] as const) {
    await typeTape(page, tape);
    await expect(page.getByTestId('fit-state-label')).toHaveAttribute('data-state', name);
    await page.waitForTimeout(1200);
    const shot = await page.screenshot({ clip });
    writeFileSync(`artifacts/local/body-fit-task5-fitmap-front-${tape}.png`, shot);
    const found = count(shot, hex);
    console.log(`fit map pixels in the clip at ${tape} mm: ${name} ${found}`);
    expect(found).toBeGreaterThan(8);
  }
});

test('the numbers of the looks-worn passes: the age of the mask and the main-thread time of the extra passes (test machine)', async ({ page }) => {
  await openFit(page, '?fit=debug', 'bracelet');
  await showArm(page, 58);
  await typeTape(page, 154);
  await expect(canvasOf(page)).toHaveAttribute('data-fit-occlusion', 'mask');
  const line = page.getByTestId('fit-debug-line');
  // The debug line shows the mask's age since its capture, the capture-to-arrival time, the occlusion mode, the light and the extra passes.
  await expect(line).toContainText(/遮罩 \d+ ms 前（拍攝到收到 \d+ ms，mask）/, { timeout: 20_000 });
  await expect(line).toContainText(/光線 \d\.\d\d/);
  await expect(line).toContainText(/額外繪製 [\d.]+ ms/);
  const ages: number[] = [];
  const extra: number[] = [];
  const total: number[] = [];
  for (let i = 0; i < 16; i++) {
    await page.waitForTimeout(500);
    const data = await canvasOf(page).evaluate(element => ({ age: element.dataset.fitMaskAge, extra: element.dataset.fitExtraMs, total: element.dataset.fitMs }));
    if (data.age && data.age !== '-') ages.push(Number(data.age));
    if (data.extra && data.extra !== '-') extra.push(Number(data.extra));
    if (data.total && data.total !== '-') total.push(Number(data.total));
  }
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;
  const summary = {
    note: 'test machine, PLAYWRIGHT_GPU as run; not the user laptop',
    samples: extra.length, maskAgeMs: { median: median(ages), max: Math.max(...ages) },
    extraPassesMs: { median: median(extra), max: Math.max(...extra) }, wholeWearViewMs: { median: median(total), max: Math.max(...total) },
    debugLine: await line.textContent(),
  };
  mkdirSync('artifacts/local', { recursive: true });
  writeFileSync('artifacts/local/body-fit-task5-numbers.json', JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
  expect(ages.length).toBeGreaterThan(5);
  // A mask that arrives late (a stall of the test machine) can be older than the limit for a moment; the typical age is well under it.
  expect(median(ages)).toBeLessThan(MASK_MAX_AGE_MS);
  expect(extra.length).toBeGreaterThan(5);
  // Design 4.4: under 2.5 ms for the extra passes.
  expect(median(extra)).toBeLessThan(2.5);
});

test('a tape value typed while the arm is out of view keeps the bracelet visible when the arm comes back (review of Task 5)', async ({ page }) => {
  await openFit(page, '', 'bracelet');
  const canvas = canvasOf(page);
  let shown = await showArm(page, 58);
  await expect(canvas).toHaveAttribute('data-arm-preview', 'visible');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1500);
  const shot = async () => {
    const { at } = await armPoints(page, shown);
    const centre = at(0, 0);
    const clip = { x: Math.max(0, Math.round(centre.x - 120)), y: Math.max(0, Math.round(centre.y - 90)), width: 240, height: 180 };
    return { image: decodePng(await page.screenshot({ clip })), centre: { x: centre.x - clip.x, y: centre.y - clip.y } };
  };
  // The case faces the camera at the band centre: its drawn colour, and how many pixels of the clip have it.
  const before = await shot();
  const caseColor = meanColor(before.image, before.centre.x, before.centre.y, 2);
  const caseBefore = countNear(before.image, caseColor, 30);
  expect(caseBefore).toBeGreaterThan(200);
  // The arm leaves the picture and the bracelet fades out; the tape value is typed then (a new fit map is built while nothing is shown).
  await hideBody(page);
  await expect(canvas).toHaveAttribute('data-arm-preview', 'hidden', { timeout: 10_000 });
  await typeTape(page, 160);
  await expect(page.getByTestId('fit-state-label')).toBeVisible();
  shown = await showArm(page, 58);
  await expect(canvas).toHaveAttribute('data-arm-preview', 'visible');
  await page.waitForTimeout(1500);
  const after = await shot();
  const caseAfter = countNear(after.image, caseColor, 30);
  console.log(`case pixels before ${caseBefore}, after the tape value typed out of view ${caseAfter}`);
  expect(caseAfter).toBeGreaterThan(0.5 * caseBefore);
});
// ---- Body fit, Task 6b: the agent's fit card, the measurement in the request, and 調整為合適尺寸 (spec body-fit R65, R69, R71, R82).

/** The fit summary the panel shows (`data-fit-summary`), or null while nothing is measured. */
const fitSummaryOf = async (page: Page): Promise<FitSummary | null> =>
  JSON.parse(await page.getByTestId('fit-panel').getAttribute('data-fit-summary') ?? 'null') as FitSummary | null;
const fitStateOf = async (page: Page) => (await fitSummaryOf(page))?.state ?? null;

/** The panel's focus mode puts the agent dock away; the test presses 專注 off so the agent's 執行 button is on screen. */
async function leaveFocus(page: Page): Promise<void> {
  const focus = page.getByRole('button', { name: '專注', exact: true });
  if ((await page.locator('.workbench').getAttribute('data-focus')) === 'true') await focus.click();
  await expect(focus).toHaveAttribute('aria-pressed', 'false');
}

/** A wrist from a tape circumference alone, as `wristEllipse` (shared/fit.ts) makes it: no measuring step, so the default thickness ratio. */
function tapeWrist(circumferenceMm: number): { width: number; thickness: number } {
  const width = circumferenceMm / ellipsePerimeter(0.5, DEFAULT_THICKNESS_RATIO / 2);
  return { width, thickness: width * DEFAULT_THICKNESS_RATIO };
}

/** The demo bracelet sized for the tape wrist, the way the page's 調整為合適尺寸 sizes it (comfort clearance, no passage step). */
function resizedBracelet(circumferenceMm: number): ModelSpec {
  const { width, thickness } = tapeWrist(circumferenceMm);
  const measured = (mm: number) => ({ mm, source: 'tape' as const, spreadMm: null });
  return resizeRing({
    model: demoBraceletModel(), ringPartId: 'band', widthMm: width, thicknessMm: thickness, clearanceMm: CLEARANCE_PRESETS_MM.comfort, rollDeg: 0,
    arm: armProfileOf({ width: measured(width), thickness: measured(thickness), profile: [] }), placement: DEFAULT_PLACEMENT,
  }).model;
}

/** Sends one agent run from the agent panel. The routed stream answers with `events`; the request bodies are kept in `requests`. */
async function runAgent(page: Page, instruction: string, events: string, requests: unknown[]): Promise<void> {
  await page.route('**/api/agent', route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ status: 200, contentType: 'text/event-stream', body: events });
  });
  await page.getByLabel('任務指示', { exact: true }).fill(instruction);
  await page.getByRole('button', { name: /^執行/ }).click();
}

test('a fit_to_body result shows its fit card, and the resized bracelet from the agent makes the fit fit', async ({ page }) => {
  await openFit(page, '', 'bracelet');
  await leaveFocus(page);
  await showArm(page, 58);
  await typeTape(page, 160);
  await expect.poll(() => fitStateOf(page)).not.toBeNull();
  const before = (await fitSummaryOf(page))!;
  expect(before.state).not.toBe('fits');
  const id = (await page.getByTestId('scene-canvas').getAttribute('data-active-object-id'))!;
  // The "after" summary is a stand-in with the same shape: the page's own fit is what the test checks below.
  const detail: FitToBodyDetail = {
    objectId: id, method: 'resize', before, after: { ...before, state: 'fits', classes: 'g'.repeat(before.classes.length) },
    changes: 1, message: '已調整為合適尺寸，手腕 160 mm。',
  };
  const result: ToolResult = { tool: 'fit_to_body', ok: true, summary: detail.message, detail, stateChange: null };
  const change: StateChange = {
    activeObjectId: null, object: { op: 'model', objectId: id, model: resizedBracelet(160), source: 'claude', providerModel: 'test-double' },
    selection: null, explode: null, tryOn: null,
  };
  const body = [
    serializeSseEvent('tool', { tool: 'fit_to_body', label: '貼合計算', argsJson: '{}' }),
    serializeSseEvent('result', result),
    serializeSseEvent('state', change),
    serializeSseEvent('final', { reply: '已把手環調整成合適尺寸。' }),
    serializeSseEvent('done', {}),
  ].join('');
  const requests: unknown[] = [];
  await runAgent(page, '幫我把手環調整成適合我的手腕', body, requests);
  await expect(page.getByTestId('agent-reply')).toContainText('已把手環調整成合適尺寸。');
  await expect(page.getByTestId('agent-fit-card')).toBeVisible();
  await expect(page.getByTestId('fit-card-after')).toContainText('合適');
  await expect(page.getByTestId('fit-card-message')).toHaveText('已調整為合適尺寸，手腕 160 mm。');
  await expect.poll(() => fitStateOf(page)).toBe('fits');
  // The agent run is the one request this test makes on purpose; body fit itself makes none (R108).
  apiRequests.length = 0;
});

test('while fitting, the agent request carries the measurement as numbers, and no image or mask', async ({ page }) => {
  await openFit(page, '', 'bracelet');
  await leaveFocus(page);
  await showArm(page, 58);
  await typeTape(page, 160);
  await expect.poll(() => fitStateOf(page)).not.toBeNull();
  const id = (await page.getByTestId('scene-canvas').getAttribute('data-active-object-id'))!;
  const requests: unknown[] = [];
  const body = [serializeSseEvent('final', { reply: '收到。' }), serializeSseEvent('done', {})].join('');
  await runAgent(page, '看看我的手腕', body, requests);
  await expect(page.getByTestId('agent-reply')).toContainText('收到。');
  apiRequests.length = 0;
  expect(requests).toHaveLength(1);
  const sent = requests[0] as { body?: { anchor: string; objectId: string; wrist: { circumference: { mm: number; source: string } } | null; fit: unknown } };
  expect(sent.body).toBeDefined();
  expect(sent.body!.anchor).toBe('wrist');
  expect(sent.body!.objectId).toBe(id);
  expect(sent.body!.wrist!.circumference.mm).toBeCloseTo(160, 6);
  expect(sent.body!.wrist!.circumference.source).toBe('tape');
  expect(sent.body!.fit).toBeNull();
  // No key of the request body names an image, a mask, a landmark, a frame or a video at any depth.
  expect(JSON.stringify(sent.body)).not.toMatch(/"[^"]*(image|mask|landmark|frame|video)[^"]*":/i);
});

test('調整為合適尺寸 resizes the worn ring to the wrist as one step, and 復原 restores the state before', async ({ page }) => {
  await openFit(page, '', 'bracelet');
  await showArm(page, 58);
  await typeTape(page, 160);
  await expect.poll(() => fitStateOf(page)).not.toBeNull();
  const before = (await fitSummaryOf(page))!;
  expect(before.state).not.toBe('fits');
  const resize = page.getByRole('button', { name: '調整為合適尺寸', exact: true });
  await expect(resize).toBeEnabled();
  await resize.click();
  await expect.poll(() => fitStateOf(page)).toBe('fits');
  await page.getByRole('button', { name: '復原', exact: true }).click();
  await expect.poll(() => fitStateOf(page)).toBe(before.state);
});
