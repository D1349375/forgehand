import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { demoModel } from '../../shared/demo';
import { installFakeHands } from './fake-hands';
import { closePanelByToggle, freeEmptyPoint, openPanel } from './workbench-helpers';

// The full-screen workbench (spec workbench-ui, Task 3): the stage fills the window, the panels live in docks and follow the edges of
// the panel model, the scene is framed in the free area, and exactly one demo button is on screen. `/api/*` is routed; the Three.js scene is real.
const canvas = (page: Page) => page.getByTestId('scene-canvas');
const toggle = (page: Page, title: string) => page.getByRole('button', { name: title, exact: true });
const panel = (page: Page, id: string) => page.locator(`[data-panel="${id}"]`);
const demoButtons = (page: Page) => page.getByRole('button', { name: /^載入示範模型/ });
/** [toggle title, panel id, close button name] of every panel the page can show with a loaded demo. */
const PANELS: ReadonlyArray<[string, string, string]> = [
  ['生成與修改', 'create', '關閉生成與修改'],
  ['物件', 'objects', '關閉物件面板'],
  ['接合', 'joints', '關閉接合面板'],
  ['列印設定', 'printer', '關閉列印設定'],
  ['詳細資料', 'details', '關閉詳細資料'],
];

async function loadDemo(page: Page) {
  await page.goto('/');
  await demoButtons(page).click();
  await expect(canvas(page)).toHaveAttribute('data-model-name', demoModel.name);
}
async function scrolls(page: Page) {
  return page.evaluate(() => ({ x: document.documentElement.scrollWidth - window.innerWidth, y: document.documentElement.scrollHeight - window.innerHeight }));
}

test.beforeEach(async ({ context, page }) => {
  await installFakeHands(context);
  await page.route('**/api/status', route => route.fulfill({ json: { configured: true, provider: 'codex', model: 'test-double-not-a-real-model' } }));
});

test('the page never scrolls and exactly one 載入示範模型 is on screen, before and after a model is loaded', async ({ page }) => {
  await page.goto('/');
  await expect(demoButtons(page)).toHaveCount(1);
  await expect(demoButtons(page)).toHaveAccessibleName('載入示範模型');
  expect((await scrolls(page)).y).toBeLessThanOrEqual(0);
  const box = (await page.getByTestId('viewport').boundingBox())!;
  expect(box).toMatchObject({ x: 0, y: 0, width: 1440, height: 1000 });
  await demoButtons(page).click();
  await expect(canvas(page)).toHaveAttribute('data-model-name', demoModel.name);
  await expect(demoButtons(page)).toHaveCount(1);
  await expect(demoButtons(page)).toHaveAccessibleName('載入示範模型 非 AI 生成');
  const afterLoad = await scrolls(page);
  expect(afterLoad.x).toBeLessThanOrEqual(0);
  expect(afterLoad.y).toBeLessThanOrEqual(0);
  // The demo selector keeps its name and sits next to the one button.
  await expect(page.getByLabel('示範物件', { exact: true })).toHaveCount(1);
});

test('every panel opens by its toggle with the focus on its heading, closes by its close button and by Esc, and the focus goes back to the toggle', async ({ page }) => {
  await loadDemo(page);
  for (const [title, id, close] of PANELS) {
    await closePanelByToggle(page, title);
    await expect(panel(page, id)).toHaveCount(0);
    await toggle(page, title).click();
    await expect(toggle(page, title)).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle(page, title)).toHaveAttribute('aria-controls', `panel-${id}`);
    await expect(panel(page, id)).toBeVisible();
    await expect.poll(() => page.evaluate(panelId => document.activeElement?.closest(`[data-panel="${panelId}"]`) !== null && document.activeElement?.tagName === 'H2', id)).toBe(true);
    // Close button.
    await page.getByRole('button', { name: close, exact: true }).click();
    await expect(panel(page, id)).toHaveCount(0);
    await expect(toggle(page, title)).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle(page, title)).toBeFocused();
    // Esc, with the focus on the panel's heading.
    await toggle(page, title).click();
    await expect(panel(page, id)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel(page, id)).toHaveCount(0);
    await expect(toggle(page, title)).toBeFocused();
  }
  expect((await scrolls(page)).y).toBeLessThanOrEqual(0);
});

test('/ expands the agent panel and focuses 任務指示, and the toggle and Esc collapse it', async ({ page }) => {
  await loadDemo(page);
  const agent = toggle(page, '代理');
  await expect(agent).toHaveAttribute('aria-expanded', 'false');
  await page.getByTestId('viewport').click({ position: { x: 700, y: 500 } });
  await page.keyboard.press('/');
  await expect(agent).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByLabel('任務指示', { exact: true })).toBeFocused();
  // A slash typed into a field stays a slash.
  await page.keyboard.type('a/b');
  await expect(page.getByLabel('任務指示', { exact: true })).toHaveValue('a/b');
  await agent.click();
  await expect(agent).toHaveAttribute('aria-expanded', 'false');
  await agent.click();
  await expect(page.locator('.dock-left')).toHaveAttribute('data-expanded', 'true');
  await page.getByRole('button', { name: '收合代理對話', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(agent).toHaveAttribute('aria-expanded', 'false');
});

test('panels open by themselves on their edges only: 零件, 物件, 接合 and 生成與修改, and a closed panel stays closed', async ({ page }) => {
  // An empty workspace starts with 生成與修改 open and nothing else.
  await page.goto('/');
  await expect(toggle(page, '生成與修改')).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle(page, '詳細資料')).toHaveAttribute('aria-expanded', 'false');
  await demoButtons(page).click();
  await expect(canvas(page)).toHaveAttribute('data-model-name', demoModel.name);
  // 零件: the toggle exists only with a selection; selecting opens the panel, clearing the selection closes it.
  await expect(toggle(page, '零件')).toHaveCount(0);
  await page.getByRole('list', { name: '零件清單' }).getByRole('button', { name: /^外殼/ }).click();
  await expect(toggle(page, '零件')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('part-editor')).toBeVisible();
  const empty = await freeEmptyPoint(page);
  await page.mouse.click(empty.x, empty.y);
  await expect(canvas(page)).toHaveAttribute('data-selected-ids', '');
  await expect(toggle(page, '零件')).toHaveCount(0);
  await expect(panel(page, 'part')).toHaveCount(0);
  // 物件 and 接合 open when the second object arrives; 列印設定 and 詳細資料 never do.
  await expect(panel(page, 'objects')).toHaveCount(0);
  await demoButtons(page).click();
  await expect(canvas(page)).toHaveAttribute('data-object-count', '2');
  await expect(panel(page, 'objects')).toBeVisible();
  await expect(panel(page, 'joints')).toBeVisible();
  await expect(panel(page, 'printer')).toHaveCount(0);
  await expect(panel(page, 'details')).toHaveCount(0);
  // The user's close wins: a third object is no new edge.
  await page.getByRole('button', { name: '關閉物件面板', exact: true }).click();
  await demoButtons(page).click();
  await expect(canvas(page)).toHaveAttribute('data-object-count', '3');
  await expect(panel(page, 'objects')).toHaveCount(0);
});

test('a request that ends with an error opens 生成與修改 again after the user closed it', async ({ page }) => {
  let release: (() => void) | undefined;
  await page.route('**/api/generate', async route => {
    await new Promise<void>(resolve => { release = resolve; });
    await route.fulfill({ status: 502, json: { error: { code: 'PROVIDER_ERROR', message: '模型服務暫時無法使用，請重試。' } } });
  });
  await page.goto('/');
  await page.getByLabel('物件描述', { exact: true }).fill('一張桌子');
  await page.getByRole('button', { name: '生成 3D 草案', exact: true }).click();
  await expect.poll(() => Boolean(release)).toBe(true);
  await page.getByRole('button', { name: '關閉生成與修改', exact: true }).click();
  await expect(panel(page, 'create')).toHaveCount(0);
  release!();
  await expect(panel(page, 'create')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('模型服務暫時無法使用');
  await expect(page.getByRole('button', { name: '重試生成', exact: true })).toBeVisible();
});

test('opening and closing panels never resizes the canvas or moves the camera', async ({ page }) => {
  await loadDemo(page);
  await page.waitForTimeout(700);
  const box = await canvas(page).boundingBox();
  const camera = await canvas(page).getAttribute('data-camera-position');
  for (const [title] of PANELS) await openPanel(page, title);
  await toggle(page, '代理').click();
  expect(await canvas(page).boundingBox()).toEqual(box);
  for (const [title] of PANELS) await closePanelByToggle(page, title);
  await toggle(page, '代理').click();
  expect(await canvas(page).boundingBox()).toEqual(box);
  expect(await canvas(page).getAttribute('data-camera-position')).toBe(camera);
});

test('closing 接合 ends a running mouse join', async ({ page }) => {
  await loadDemo(page);
  await demoButtons(page).click();
  await expect(canvas(page)).toHaveAttribute('data-object-count', '2');
  await page.getByRole('button', { name: '新增接合', exact: true }).click();
  await expect(page.getByTestId('mouse-join-status')).toBeVisible();
  await page.getByRole('button', { name: '關閉接合面板', exact: true }).click();
  await expect(page.getByTestId('mouse-join-status')).toHaveCount(0);
  await openPanel(page, '接合');
  await expect(page.getByRole('button', { name: '新增接合', exact: true })).toBeVisible();
  await expect(page.getByTestId('mouse-join-status')).toHaveCount(0);
});

test('the demo is framed inside the free area, clear of the HUD, the docks and the bottom zone', async ({ page }, testInfo) => {
  await loadDemo(page);
  await page.waitForTimeout(900);
  const free = await page.evaluate(() => {
    const rect = (selector: string) => document.querySelector(selector)?.getBoundingClientRect() ?? null;
    const hud = rect('.hud')!;
    const dock = document.querySelector('.dock-right > :not([hidden])') ? rect('.dock-right')! : null;
    const bottoms = ['.status-bar', '.parts-tray', '.dock-left'].map(rect).filter(Boolean).map(box => box!.top);
    return { left: 0, top: hud.bottom, right: dock ? dock.left : window.innerWidth, bottom: Math.min(window.innerHeight, ...bottoms) };
  });
  for (const part of demoModel.parts) {
    const point = await page.evaluate(id => window.__forgehandScene?.projectPart(id), part.id);
    expect(point, part.id).toBeTruthy();
    expect(point!.x, `${part.id} x`).toBeGreaterThan(free.left);
    expect(point!.x, `${part.id} x`).toBeLessThan(free.right);
    expect(point!.y, `${part.id} y`).toBeGreaterThan(free.top);
    expect(point!.y, `${part.id} y`).toBeLessThan(free.bottom);
  }
  // 重設視角 frames it again in the same place.
  const camera = await canvas(page).getAttribute('data-camera-position');
  await page.getByRole('button', { name: '重設視角', exact: true }).click();
  await page.waitForTimeout(700);
  expect(await canvas(page).getAttribute('data-camera-position')).toBe(camera);
  await testInfo.attach('workbench-demo-free-area', { body: await page.screenshot(), contentType: 'image/png' });
});

test('screenshots: the demo with two panels open, and try-on with the fit panel in the right dock', async ({ page }, testInfo) => {
  await loadDemo(page);
  await openPanel(page, '物件');
  await openPanel(page, '詳細資料');
  await page.waitForTimeout(900);
  mkdirSync('artifacts/local', { recursive: true });
  const demo = await page.screenshot({ path: 'artifacts/local/workbench-task3-demo-two-panels.png' });
  await testInfo.attach('demo with two panels open', { body: demo, contentType: 'image/png' });
  await page.getByRole('button', { name: '試戴', exact: true }).click();
  await expect(page.getByTestId('fit-panel')).toBeVisible();
  await expect(toggle(page, '試戴量測')).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(() => page.evaluate(() => (document.querySelector('video.camera-video') as HTMLVideoElement | null)?.videoWidth ?? 0)).toBeGreaterThan(0);
  await page.waitForTimeout(900);
  const tryOn = await page.screenshot({ path: 'artifacts/local/workbench-task3-try-on-fit-panel.png' });
  await testInfo.attach('try-on with the fit panel', { body: tryOn, contentType: 'image/png' });
  // The fit panel is a dock panel of its own: it closes without ending 試戴, and its session keeps running.
  await page.getByRole('button', { name: '關閉試戴量測', exact: true }).click();
  await expect(toggle(page, '試戴量測')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: '試戴', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fit-panel')).toBeHidden();
  await openPanel(page, '試戴量測');
  await expect(page.getByTestId('fit-panel')).toBeVisible();
});

test('a narrow window keeps the scene visible, the docks become one sheet and nothing scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByLabel('物件描述', { exact: true })).toBeVisible();
  await expect(page.locator('.workbench')).toHaveAttribute('data-layout', 'narrow');
  await demoButtons(page).click();
  await expect(canvas(page)).toHaveAttribute('data-model-name', demoModel.name);
  await expect(canvas(page)).toBeVisible();
  const sheet = (await page.locator('.docks').boundingBox())!;
  expect(sheet.height).toBeLessThanOrEqual(844 * 0.55 + 1);
  const scroll = await scrolls(page);
  expect(scroll.x).toBeLessThanOrEqual(1);
  expect(scroll.y).toBeLessThanOrEqual(0);
});

test('the little moments: the start line, the arrival tag and the camera line, with the motion off under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    let calls = 0;
    navigator.mediaDevices.getUserMedia = constraints => ++calls === 1 ? Promise.reject(new DOMException('test denial', 'NotAllowedError')) : original(constraints);
  });
  await page.goto('/');
  await expect(page.locator('.moment-start-line')).toBeVisible();
  await expect(page.locator('.moment-start-line')).toContainText('寫下一句話');
  expect(await page.locator('.moment-pupil').evaluate(element => getComputedStyle(element).animationName)).toBe('none');
  // The camera error keeps its facts and gains one line of its own inside the same alert.
  await page.getByRole('button', { name: '開啟攝影機', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(/攝影機|權限|授權/);
  await expect(page.getByRole('alert').locator('.moment-camera-error')).toBeVisible();
  await demoButtons(page).click();
  await expect(page.locator('.moment-arrival-tag')).toBeVisible();
  await expect(page.locator('.tone-line[data-moment="arrival"]')).toBeVisible();
  // Under reduced motion the glow is not drawn at all.
  await expect(page.locator('.moment-arrival-glow')).toBeHidden();
  await expect(page.locator('.moment-arrival-tag')).toHaveCount(0, { timeout: 10_000 });
});

// Task 3a (requirements 14 and 15): focus mode, the shorter part list and the mascot.
const critter = (page: Page) => page.locator('.critter');
const focusButton = (page: Page) => page.getByRole('button', { name: '專注', exact: true });

test('專注 hides the part list and puts the open panels away, a part picked in the scene opens nothing, and the second press shows the list again', async ({ page }) => {
  await loadDemo(page);
  await openPanel(page, '物件');
  await expect(page.getByRole('list', { name: '零件清單' })).toBeVisible();
  await expect(focusButton(page)).toHaveAttribute('aria-pressed', 'false');
  await focusButton(page).click();
  await expect(focusButton(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.workbench')).toHaveAttribute('data-focus', 'true');
  await expect(page.getByRole('list', { name: '零件清單' })).toHaveCount(0);
  await expect(panel(page, 'objects')).toHaveCount(0);
  await expect(toggle(page, '物件')).toHaveAttribute('aria-expanded', 'false');
  // A part picked in the scene selects it, and 零件 stays closed.
  const part = demoModel.parts[0]!;
  const point = await page.evaluate(id => window.__forgehandScene?.projectPart(id), part.id);
  expect(point).toBeTruthy();
  await page.mouse.click(point!.x, point!.y);
  // The point lies on the housing's projection; a part in front of it may take the click, so any picked part counts.
  await expect(canvas(page)).not.toHaveAttribute('data-selected-ids', '');
  await expect(panel(page, 'part')).toHaveCount(0);
  await expect(toggle(page, '零件')).toHaveAttribute('aria-expanded', 'false');
  // The agent dock is put away too, and its own toggle still expands it.
  await expect(page.locator('.dock-left')).toBeHidden();
  await toggle(page, '代理').click();
  await expect(page.locator('.dock-left')).toBeVisible();
  await toggle(page, '代理').click();
  await expect(page.locator('.dock-left')).toBeHidden();
  // The second press leaves focus, and the part list comes back with the selection.
  await focusButton(page).click();
  await expect(focusButton(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.workbench')).toHaveAttribute('data-focus', 'false');
  await expect(page.getByRole('list', { name: '零件清單' })).toBeVisible();
});

test('turning 手勢 on with the camera on enters focus by itself, and leaving focus by hand holds until the next edge', async ({ page }) => {
  await loadDemo(page);
  await page.getByRole('button', { name: '開啟攝影機', exact: true }).click();
  // Hand control is on as soon as the camera is on, so the edge comes with the camera.
  await expect(page.locator('.workbench')).toHaveAttribute('data-focus', 'true');
  const hands = page.getByRole('button', { name: '手勢', exact: true });
  await expect(hands).toHaveAttribute('aria-pressed', 'true');
  await focusButton(page).click();
  await expect(page.locator('.workbench')).toHaveAttribute('data-focus', 'false');
  await hands.click();
  await expect(hands).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.workbench')).toHaveAttribute('data-focus', 'false');
  await hands.click();
  await expect(hands).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.workbench')).toHaveAttribute('data-focus', 'true');
});

test('the part list is a thin row of large names, with the id line out of sight', async ({ page }) => {
  await loadDemo(page);
  const tray = (await page.locator('.parts-tray').boundingBox())!;
  expect(tray.height).toBeGreaterThanOrEqual(56);
  expect(tray.height).toBeLessThanOrEqual(64);
  const name = page.getByRole('list', { name: '零件清單' }).getByRole('button').first();
  await expect(name.locator('small')).toBeHidden();
  expect(await name.evaluate(element => getComputedStyle(element).fontSize)).toBe('15px');
});

test('the mascot lurks on the empty page, pops or turns happy after the demo arrives', async ({ page }) => {
  await page.goto('/');
  await expect(critter(page)).toHaveAttribute('data-critter-state', 'lurking');
  await demoButtons(page).click();
  await expect(canvas(page)).toHaveAttribute('data-model-name', demoModel.name);
  await expect(critter(page)).toHaveAttribute('data-critter-state', /^(pop|happy)$/);
  // The pop ends on its own: after it the mascot is happy, the arrival moment's end state.
  await expect(critter(page)).toHaveAttribute('data-critter-state', 'happy', { timeout: 5_000 });
});

test('the mascot pops once after the idle time with no activity, then lurks again', async ({ page }) => {
  await page.goto('/?critter-idle=1500');
  await page.waitForFunction(() => document.querySelector('.critter')?.getAttribute('data-critter-state') === 'pop', undefined, { polling: 50, timeout: 15_000 });
  await expect(critter(page)).toHaveAttribute('data-critter-state', 'lurking', { timeout: 5_000 });
  // The timer starts again only with new activity, so no second startle comes by itself.
  await page.waitForTimeout(2_500);
  await expect(critter(page)).toHaveAttribute('data-critter-state', 'lurking');
});

test('under reduced motion the mascot has no animation at all, and its poses stay in place', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?critter-idle=1500');
  await expect(critter(page)).toHaveAttribute('data-critter-state', 'lurking');
  for (const selector of ['.critter', '.critter #critter-eye-left', '.critter #critter-eye-right', '.critter #critter-hide-plates']) {
    expect(await page.locator(selector).evaluate(element => getComputedStyle(element).animationName), selector).toBe('none');
  }
  // The pop pose holds without motion: the claws are open where the pose puts them.
  await page.waitForFunction(() => document.querySelector('.critter')?.getAttribute('data-critter-state') === 'pop', undefined, { polling: 50, timeout: 15_000 });
  const claw = page.locator('.critter #critter-claw-left-upper');
  expect(await claw.evaluate(element => getComputedStyle(element).transform)).not.toBe('none');
  expect(await critter(page).evaluate(element => getComputedStyle(element).animationName)).toBe('none');
});

test('screenshots: the demo in focus mode with the part list hidden, and the mascot in its pop pose', async ({ page }, testInfo) => {
  await loadDemo(page);
  await focusButton(page).click();
  await expect(page.locator('.workbench')).toHaveAttribute('data-focus', 'true');
  await page.waitForTimeout(900);
  mkdirSync('artifacts/local', { recursive: true });
  const focus = await page.screenshot({ path: 'artifacts/local/workbench-3a-focus-demo.png' });
  await testInfo.attach('demo in focus mode', { body: focus, contentType: 'image/png' });
  // The pop lasts 900 ms, so the mascot is photographed right after the state changes; the state is checked again after the capture.
  await page.goto('/?critter-idle=1000');
  await page.waitForFunction(() => document.querySelector('.critter')?.getAttribute('data-critter-state') === 'pop', undefined, { polling: 20, timeout: 15_000 });
  // An element screenshot waits until the element stops moving, which is too late for the pop, so a fixed clip of the corner is taken.
  const pop = await page.screenshot({ path: 'artifacts/local/workbench-3a-critter-pop.png', clip: { x: 1200, y: 760, width: 240, height: 240 } });
  await testInfo.attach('mascot in the pop pose', { body: pop, contentType: 'image/png' });
  await expect(critter(page)).toHaveAttribute('data-critter-state', 'pop');
});
