import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { installFakeHands } from './fake-hands';
import { agentReplyBody, installFakeLive, routeVoice, voiceErrorRoute } from './fake-live';
import { openPanel } from './workbench-helpers';
// Voice (voice design section 11, cases 1 to 11, plus the hint and the page-leave check). GPT-Live is a fake peer
// (fake-live.ts); /api/voice/* and /api/agent are routed. No OpenAI call, no key. The Three.js scene is real.
const voiceToggle = (page: Page) => page.getByTestId('voice-toggle');
const voiceState = (page: Page) => page.getByTestId('voice-state');
const voiceTranscript = (page: Page) => page.getByTestId('voice-transcript');
const instructionBox = (page: Page) => page.getByLabel('任務指示', { exact: true });
const voiceToggleHud = (page: Page) => page.locator('#toggle-voice');
const NOTICE_KEY = 'forgehand.voice-notice.v1';
/** A picture of the voice panel in one state, for the report. Written to artifacts/local/voice-shots (git-ignored). */
async function shot(page: Page, name: string) {
  const folder = path.resolve('artifacts', 'local', 'voice-shots');
  mkdirSync(folder, { recursive: true });
  await page.getByTestId('voice-panel').screenshot({ path: path.join(folder, `${name}.png`) });
}
/** Marks the voice notice as accepted before any page script runs (the notice is tested in case 2 only). */
async function acceptNotice(page: Page) {
  await page.addInitScript(key => localStorage.setItem(key, 'accepted'), NOTICE_KEY);
}
async function openVoice(page: Page) {
  await openPanel(page, '語音');
}
/** The live controller's state, read from the page's own fake peer. */
async function sentEvents(page: Page) {
  return page.evaluate(() => window.__live.sent);
}
async function emit(page: Page, event: Record<string, unknown>) {
  await page.evaluate(event => window.__live.emit(event), event);
}
const inputDelta = (delta: string) => ({ type: 'session.input_transcript.delta', delta, start_ms: 0, end_ms: 100 });
const outputDelta = (delta: string) => ({ type: 'session.output_transcript.delta', delta, start_ms: 0, end_ms: 100 });
const delegation = (id: string) => ({ type: 'session.delegation.created', delegation: { id }, offset_ms: 0 });
/** Press, accept the notice, and let the fake service say it started. */
/** Waits until the page has created a new fake peer (and its data channel) for this start. */
async function waitForNewPeer(page: Page, before: number) {
  await expect.poll(() => page.evaluate(() => window.__live.peers)).toBe(before + 1);
}
async function startVoice(page: Page) {
  const before = await page.evaluate(() => window.__live.peers);
  await voiceToggle(page).click();
  // The notice shows only before the first accepted start (case 2 checks that); later starts go straight on.
  const agree = page.getByRole('button', { name: '同意並開始', exact: true });
  if (await agree.count()) await agree.click();
  await expect(voiceState(page)).toContainText('連線中');
  await waitForNewPeer(page, before);
  await emit(page, { type: 'session.started' });
  await expect(voiceState(page)).toContainText('聆聽中');
}
test.beforeEach(async ({ context, page }) => {
  test.setTimeout(150_000);
  // Camera on in the one case that needs it: the fake hands keep MediaPipe from loading a model.
  await installFakeHands(context);
  await installFakeLive(page);
  await page.route('**/api/status', route => route.fulfill({ json: { configured: true, provider: 'openai', model: 'test-double-not-a-real-model' } }));
  await routeVoice(page);
});
test('1. nothing happens on load: no /api/voice request and no microphone', async ({ page }) => {
  const voiceRequests: string[] = [];
  page.on('request', request => {
    if (request.url().includes('/api/voice/')) voiceRequests.push(request.url());
  });
  await page.goto('/');
  await expect(voiceToggleHud(page)).toBeVisible();
  await expect(page.locator('.workbench')).toBeVisible();
  expect(voiceRequests).toEqual([]);
  expect(await page.evaluate(() => window.__live.audioCalls)).toBe(0);
  expect(await page.evaluate(() => window.__live.peers)).toBe(0);
});
test('2. the first press shows the notice; cancel leaves everything off; agree starts; the next press skips the notice', async ({ page }) => {
  await page.goto('/');
  await openVoice(page);
  await voiceToggle(page).click();
  const notice = page.getByTestId('voice-notice');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('OpenAI');
  await expect(notice).toContainText('0.05');
  await expect(notice).toContainText('攝影機畫面不會傳送');
  await expect(page.getByRole('button', { name: '同意並開始', exact: true })).toBeFocused();
  await shot(page, '1-notice');
  await page.getByRole('button', { name: '先不要', exact: true }).click();
  await expect(notice).toHaveCount(0);
  await expect(voiceState(page)).toContainText('未開啟');
  await shot(page, '0-off');
  expect(await page.evaluate(() => window.__live.audioCalls)).toBe(0);
  expect(await page.evaluate(() => window.__live.peers)).toBe(0);
  // Cancelling does not remember anything.
  expect(await page.evaluate(key => localStorage.getItem(key), NOTICE_KEY)).toBeNull();
  await startVoice(page);
  expect(await page.evaluate(key => localStorage.getItem(key), NOTICE_KEY)).toBe('accepted');
  await voiceToggle(page).click();
  await expect(voiceToggle(page)).toHaveText('開始語音');
  // A second press in the same browser goes straight to the microphone.
  const peersBefore = await page.evaluate(() => window.__live.peers);
  await voiceToggle(page).click();
  await expect(page.getByTestId('voice-notice')).toHaveCount(0);
  await expect(voiceState(page)).toContainText('連線中');
  await waitForNewPeer(page, peersBefore);
  await emit(page, { type: 'session.started' });
  await expect(voiceState(page)).toContainText('聆聽中');
  expect(await page.evaluate(() => window.__live.audioCalls)).toBe(2);
});
test('3. the demo path: speech becomes a request, the agent runs it, the commentary goes back, and the reply is spoken and shown', async ({ page }) => {
  await acceptNotice(page);
  let agentBody: { instruction?: string } | null = null;
  let acceptLanguage = '';
  await page.route('**/api/agent', async route => {
    agentBody = route.request().postDataJSON();
    acceptLanguage = route.request().headers()['accept-language'] ?? '';
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: agentReplyBody('已為你做好手環。') });
  });
  await page.goto('/');
  await openVoice(page);
  await startVoice(page);
  await emit(page, inputDelta('Make a wristband with a battery, '));
  await emit(page, inputDelta('a circuit board and a vibration module.'));
  await expect(voiceTranscript(page)).toContainText('a circuit board and a vibration module.');
  await shot(page, '2-live-transcript');
  await emit(page, delegation('d-1'));
  await expect.poll(() => agentBody?.instruction ?? '').toContain('wristband');
  expect(acceptLanguage).toContain('zh-TW');
  await expect.poll(async () => (await sentEvents(page)).filter(event => event.type === 'session.commentary.append')).toHaveLength(1);
  const [commentary] = (await sentEvents(page)).filter(event => event.type === 'session.commentary.append');
  expect(commentary).toMatchObject({ type: 'session.commentary.append', delegation_id: 'd-1' });
  expect(String(commentary!.content)).toContain('已為你做好手環。');
  await emit(page, outputDelta('Sure, putting the wristband together.'));
  await expect(voiceTranscript(page).locator('li[data-side="assistant"]')).toContainText('putting the wristband together');
  await expect(page.getByTestId('agent-reply')).toContainText('已為你做好手環。');
});
test('4. a second command while the first run is slow is held, then runs', async ({ page }) => {
  await acceptNotice(page);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const instructions: string[] = [];
  await page.route('**/api/agent', async route => {
    const body = route.request().postDataJSON() as { instruction: string };
    instructions.push(body.instruction);
    if (instructions.length === 1) await gate;
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: agentReplyBody(`好，第 ${instructions.length} 個完成。`) });
  });
  await page.goto('/');
  await openVoice(page);
  await startVoice(page);
  await emit(page, inputDelta('Make a wristband.'));
  await emit(page, delegation('d-1'));
  await expect.poll(() => instructions.length).toBe(1);
  await emit(page, inputDelta('Now explode it.'));
  await emit(page, delegation('d-2'));
  await expect(voiceState(page)).toContainText('等待代理空閒');
  expect(instructions.length).toBe(1);
  release();
  await expect.poll(() => instructions.length).toBe(2);
  expect(instructions[1]).toContain('explode');
  await expect.poll(async () => (await sentEvents(page)).filter(event => event.type === 'session.commentary.append').map(event => event.delegation_id)).toEqual(['d-1', 'd-2']);
});
test('5. stop sends session.close, the panel shows off, and the microphone track ends', async ({ page }) => {
  await acceptNotice(page);
  await page.goto('/');
  await openVoice(page);
  await startVoice(page);
  await voiceToggle(page).click();
  await expect(voiceToggle(page)).toHaveText('開始語音');
  expect((await sentEvents(page)).map(event => event.type)).toContain('session.close');
  expect(await page.evaluate(() => window.__live.tracks.map(track => track.readyState))).toEqual(['ended']);
  await expect(voiceState(page)).toContainText('未開啟');
});
test('6. mute sends the event, disables the track, and reports aria-pressed', async ({ page }) => {
  await acceptNotice(page);
  await page.goto('/');
  await openVoice(page);
  await startVoice(page);
  const mute = page.getByTestId('voice-mute');
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect(voiceState(page)).toContainText('已靜音');
  expect((await sentEvents(page)).map(event => event.type)).toContain('session.input_audio.mute');
  expect(await page.evaluate(() => window.__live.tracks.map(track => track.enabled))).toEqual([false]);
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  expect((await sentEvents(page)).map(event => event.type)).toContain('session.input_audio.unmute');
  expect(await page.evaluate(() => window.__live.tracks.map(track => track.enabled))).toEqual([true]);
});
test('7a. no key: the panel says voice needs a key, nothing opens, and the typed agent still works', async ({ page }) => {
  await routeVoice(page, { configured: false });
  await acceptNotice(page);
  await page.goto('/');
  await openVoice(page);
  await voiceToggle(page).click();
  await expect(page.getByTestId('voice-message')).toContainText('需要 OpenAI 金鑰');
  await expect(page.getByTestId('voice-message')).toHaveAttribute('role', 'alert');
  expect(await page.evaluate(() => window.__live.audioCalls)).toBe(0);
  expect(await page.evaluate(() => window.__live.peers)).toBe(0);
  await expect(instructionBox(page)).toBeEnabled();
});
test('7b. VOICE_NO_ACCESS from the session route shows the access message and releases the microphone', async ({ page }) => {
  await routeVoice(page, { session: route => voiceErrorRoute(route, 403, 'VOICE_NO_ACCESS', 'no access') });
  await acceptNotice(page);
  await page.goto('/');
  await openVoice(page);
  await voiceToggle(page).click();
  await expect(page.getByTestId('voice-message')).toContainText('GPT-Live');
  await shot(page, '3-error');
  await expect(voiceToggle(page)).toHaveText('開始語音');
  expect(await page.evaluate(() => window.__live.tracks.map(track => track.readyState))).toEqual(['ended']);
});
test('7c. microphone denied: the panel asks for permission, and typing still works', async ({ page }) => {
  await acceptNotice(page);
  await page.goto('/');
  await openVoice(page);
  await page.evaluate(() => { window.__live.denyMic = true; });
  await voiceToggle(page).click();
  await expect(page.getByTestId('voice-message')).toContainText('麥克風權限被拒絕');
  expect(await page.evaluate(() => window.__live.peers)).toBe(0);
  await expect(instructionBox(page)).toBeEnabled();
});
test('7d. no session.started within 15 seconds: voice could not connect in time', async ({ page }) => {
  await acceptNotice(page);
  await page.goto('/');
  await openVoice(page);
  await voiceToggle(page).click();
  await expect(page.getByTestId('voice-message')).toContainText('語音連線逾時', { timeout: 30_000 });
  await expect(voiceToggle(page)).toHaveText('開始語音');
  expect(await page.evaluate(() => window.__live.tracks.map(track => track.readyState))).toEqual(['ended']);
});
test('7e. the channel closes mid-session: the connection-lost message shows and the transcript stays', async ({ page }) => {
  await acceptNotice(page);
  await page.goto('/');
  await openVoice(page);
  await startVoice(page);
  await emit(page, inputDelta('before the drop'));
  await expect(voiceTranscript(page)).toContainText('before the drop');
  await page.evaluate(() => window.__live.closeChannel());
  await expect(page.getByTestId('voice-message')).toContainText('語音連線已中斷');
  await expect(voiceToggle(page)).toHaveText('開始語音');
  await expect(voiceTranscript(page)).toContainText('before the drop');
  // No used time after a drop: the final usage is unconfirmed.
  await expect(page.getByTestId('voice-used')).toHaveCount(0);
});
test('7f. a service error event is shown as a short sentence and the session goes on', async ({ page }) => {
  await acceptNotice(page);
  await page.goto('/');
  await openVoice(page);
  await startVoice(page);
  await emit(page, { type: 'error', error: { code: 'unknown_parameter', message: 'secret event text' } });
  await expect(page.getByTestId('voice-message')).toContainText('語音服務回報了錯誤');
  await expect(page.getByTestId('voice-message')).not.toContainText('secret event text');
  await expect(voiceState(page)).toContainText('聆聽中');
});
test('8a. idle auto-stop with a short timer says it stopped because nothing was said', async ({ page }) => {
  await acceptNotice(page);
  await page.goto(`/?voice-timings=${encodeURIComponent(JSON.stringify({ idleStopMs: 1500 }))}`);
  await openVoice(page);
  await startVoice(page);
  await expect(page.getByTestId('voice-message')).toContainText('分鐘沒有人說話', { timeout: 15_000 });
  await expect(voiceToggle(page)).toHaveText('開始語音');
});
test('8b. the cap warns before it ends the session and says so', async ({ page }) => {
  await acceptNotice(page);
  await page.goto(`/?voice-timings=${encodeURIComponent(JSON.stringify({ sessionCapMs: 3000, capWarnMs: 800 }))}`);
  await openVoice(page);
  await startVoice(page);
  await expect(page.getByTestId('voice-cap-warning')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('voice-message')).toContainText('已達 10 分鐘上限', { timeout: 10_000 });
  await expect(voiceToggle(page)).toHaveText('開始語音');
});
test('8c. the microphone hint shows after the wait, and the device name is shown while live', async ({ page }) => {
  await acceptNotice(page);
  await page.goto(`/?voice-timings=${encodeURIComponent(JSON.stringify({ micHintMs: 500 }))}`);
  await openVoice(page);
  await startVoice(page);
  await expect(page.getByTestId('voice-hint')).toContainText('20 秒內沒有聽到你的聲音');
  const label = await page.evaluate(() => window.__live.tracks[0]?.label ?? '');
  await expect(page.getByTestId('voice-mic')).toContainText('麥克風：');
  if (label) await expect(page.getByTestId('voice-mic')).toContainText(label);
  await emit(page, inputDelta('hello'));
  await expect(page.getByTestId('voice-hint')).toHaveCount(0);
});
test('8d. a page that is left closes the session and releases the microphone', async ({ page }) => {
  await acceptNotice(page);
  await page.goto('/');
  await openVoice(page);
  await startVoice(page);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect.poll(async () => (await sentEvents(page)).map(event => event.type)).toContain('session.close');
  expect(await page.evaluate(() => window.__live.tracks.map(track => track.readyState))).toEqual(['ended']);
});
test('9. the camera and the voice are independent: the camera request has no audio, and focus mode keeps the voice panel open', async ({ page }) => {
  await acceptNotice(page);
  let agentCalls = 0;
  await page.route('**/api/agent', async route => {
    agentCalls += 1;
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: agentReplyBody('請先開啟攝影機，再試戴手環。') });
  });
  await page.goto('/');
  await openVoice(page);
  await startVoice(page);
  await page.getByRole('button', { name: '開啟攝影機', exact: true }).click();
  await expect(page.getByRole('button', { name: '關閉攝影機', exact: true })).toBeVisible({ timeout: 30_000 });
  // Hand control turns focus mode on with the camera. The voice panel stays open, because a session is live.
  await expect(page.locator('.workbench')).toHaveAttribute('data-focus', 'true');
  await expect(voiceToggleHud(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(voiceState(page)).toContainText('聆聽中');
  const calls = await page.evaluate(() => window.__live.calls.map(call => JSON.parse(call) as { audio?: unknown; video?: unknown }));
  expect(calls.filter(call => call.audio)).toHaveLength(1);
  expect(calls.some(call => call.audio === false && call.video)).toBe(true);
  // Turning the camera off does not end voice.
  await page.getByRole('button', { name: '關閉攝影機', exact: true }).click();
  await expect(voiceState(page)).toContainText('聆聽中');
  expect((await sentEvents(page)).map(event => event.type)).not.toContain('session.close');
  // A wear request whose tool says the camera is off shows the agent's reply, and the reply is sent back.
  await page.evaluate(() => window.__live.emit({ type: 'session.input_transcript.delta', delta: 'make it fit my wrist', start_ms: 0, end_ms: 100 }));
  await page.evaluate(() => window.__live.emit({ type: 'session.delegation.created', delegation: { id: 'd-wear' }, offset_ms: 0 }));
  await expect.poll(() => agentCalls).toBe(1);
  await expect(page.getByTestId('agent-reply')).toContainText('請先開啟攝影機');
  await expect.poll(async () => (await sentEvents(page)).some(event => event.type === 'session.commentary.append' && event.delegation_id === 'd-wear')).toBe(true);
});
test('10. the page in English shows English panel text, and a language switch while live sends one instruction', async ({ page }) => {
  await acceptNotice(page);
  await page.goto('/?lang=en');
  await openPanel(page, 'Voice');
  await expect(page.locator('#toggle-voice')).toHaveText('Voice');
  await voiceToggle(page).click();
  await expect(voiceToggle(page)).toHaveText('Stop voice');
  await expect(voiceState(page)).toContainText('Connecting');
  await waitForNewPeer(page, 0);
  await emit(page, { type: 'session.started' });
  await expect(voiceState(page)).toContainText('Listening');
  await expect(page.getByRole('button', { name: 'Mute', exact: true })).toBeVisible();
  const panel = page.getByTestId('voice-panel');
  await expect(panel).not.toContainText('語音');
  await page.getByRole('group', { name: 'Interface language' }).getByRole('button', { name: '繁體中文' }).click();
  await expect(voiceState(page)).toContainText('聆聽中');
  await expect.poll(async () => (await sentEvents(page)).filter(event => event.type === 'session.instructions.append')).toHaveLength(1);
});
test('11. with voice off, the typed agent still runs and no microphone opens', async ({ page }) => {
  await page.route('**/api/agent', route => route.fulfill({ status: 200, contentType: 'text/event-stream', body: agentReplyBody('ok') }));
  await page.goto('/');
  await instructionBox(page).fill('生成一個手環');
  await page.getByRole('button', { name: /^執行/ }).click();
  await expect(page.getByTestId('agent-reply')).toContainText('ok');
  expect(await page.evaluate(() => window.__live.audioCalls)).toBe(0);
});
