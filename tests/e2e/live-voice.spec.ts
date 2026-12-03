import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { estimateCost } from '../../shared/voice';
import { agentReplyBody } from './fake-live';
/**
 * The opt-in real check (voice design section 11, requirements 44 and 45). It runs only with `RUN_LIVE_VOICE=1`, which
 * `scripts/verify-real-voice.ts` sets after the user confirms the cost. It talks to the real GPT-Live service through the
 * real server (which holds the key). The microphone is Chromium's fake capture file: a WAV made by
 * scripts/make-voice-sample.ps1. `/api/agent` is stubbed so that only GPT-Live is billed.
 * It writes a JSON report to artifacts/local/. The report holds no key and no audio.
 *
 * One scenario per run: VOICE_SCENARIO = a (English demo, P0), b (Traditional Chinese, P1), c (stubbed run longer than the
 * 30 s service idle timeout, P1). The launcher sets it.
 */
if (process.env.RUN_LIVE_VOICE === '1') {
  const scenario = process.env.VOICE_SCENARIO ?? 'a';
  const sampleDir = path.resolve('artifacts', 'local', 'voice');
  const manifest = JSON.parse(readFileSync(path.join(sampleDir, 'voice-samples.json'), 'utf8')) as Record<string, { file: string; durationS: number; sentences: string[] }>;
  const sample = manifest[scenario];
  if (!sample) throw new Error(`no sample for scenario ${scenario}; run scripts/make-voice-sample.ps1 first`);
  const samplePath = path.join(sampleDir, sample.file);
  const english = scenario !== 'b';
  // Chromium's fake microphone plays the file once (%noloop). The video fake stays as the config sets it.
  test.use({
    locale: english ? 'en-US' : 'zh-TW',
    launchOptions: {
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-audio-capture=${samplePath}%noloop`,
        ...(process.env.PLAYWRIGHT_GPU === '1' ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
      ],
    },
  });
  /** Logs what the page sends and receives on the data channel, and when the microphone opens. Event types and text only. */
  const logInit = () => {
    const events: Array<Record<string, unknown>> = [];
    (window as unknown as { __voiceLog: typeof events }).__voiceLog = events;
    const Native = window.RTCPeerConnection;
    class LoggedPeer extends Native {
      createDataChannel(label: string, options?: RTCDataChannelInit) {
        const channel = super.createDataChannel(label, options);
        channel.addEventListener('message', (event: MessageEvent) => {
          try {
            const parsed = JSON.parse(String(event.data)) as Record<string, unknown>;
            events.push({ t: performance.now(), dir: 'in', type: parsed.type, delta: parsed.delta, delegation: (parsed.delegation as { id?: string } | undefined)?.id, usage: (parsed.usage as { seconds?: number } | undefined)?.seconds, reason: parsed.reason });
          } catch {
            events.push({ t: performance.now(), dir: 'in', type: 'unparsed' });
          }
        });
        const send = channel.send.bind(channel);
        channel.send = ((data: string) => {
          try {
            const parsed = JSON.parse(data) as Record<string, unknown>;
            events.push({ t: performance.now(), dir: 'out', type: parsed.type, delegation: parsed.delegation_id });
          } catch {
            events.push({ t: performance.now(), dir: 'out', type: 'unparsed' });
          }
          send(data);
        }) as typeof channel.send;
        return channel;
      }
    }
    window.RTCPeerConnection = LoggedPeer;
    const media = navigator.mediaDevices;
    const original = media.getUserMedia.bind(media);
    media.getUserMedia = async (constraints: MediaStreamConstraints) => {
      if (constraints.audio) events.push({ t: performance.now(), dir: 'mic', type: 'mic.open' });
      return original(constraints);
    };
  };
  test(`real GPT-Live check, scenario ${scenario}`, async ({ page }) => {
    test.setTimeout(900_000);
    await page.addInitScript(logInit);
    const status = await page.request.get('/api/voice/status');
    const statusBody = (await status.json()) as { configured: boolean };
    expect(statusBody.configured, 'the server has an OpenAI key (set in its .env, not printed here)').toBe(true);
    const agentCalls: Array<{ t: number; instruction: string; sentAt: number }> = [];
    const started = Date.now();
    await page.route('**/api/agent', async route => {
      const body = route.request().postDataJSON() as { instruction?: string };
      agentCalls.push({ t: Date.now() - started, instruction: body.instruction ?? '', sentAt: Date.now() });
      // Scenario C holds the run longer than the service idle timeout (30 s), to see whether a late commentary is spoken.
      if (scenario === 'c') await new Promise(resolve => setTimeout(resolve, 35_000));
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: agentReplyBody(english ? 'The wristband is ready with the parts you named.' : '手環已完成。') });
    });
    await page.goto(english ? '/?lang=en' : '/');
    const voiceButton = english ? 'Voice' : '語音';
    const toggle = page.getByRole('button', { name: voiceButton, exact: true });
    await toggle.click();
    await page.getByTestId('voice-toggle').click();
    await page.getByRole('button', { name: english ? 'Agree and start' : '同意並開始', exact: true }).click();
    await expect(page.getByTestId('voice-state')).toContainText(english ? 'Listening' : '聆聽中', { timeout: 60_000 });
    // The sample plays once from the start of the microphone. Give it its length plus time for the answers.
    await page.waitForTimeout((sample.durationS + 5) * 1000);
    const waitFor = english ? sample.sentences.length - 1 : 0;
    await expect.poll(() => agentCalls.length, { timeout: 120_000 }).toBeGreaterThan(waitFor);
    // Scenario C: the held run answers after 35 s. Wait past that, so a late commentary has time to be spoken and logged.
    await page.waitForTimeout(scenario === 'c' ? 40_000 : 3000);
    await page.getByTestId('voice-toggle').click();
    await expect.poll(async () => (await readLog(page)).some(event => event.type === 'session.closed'), { timeout: 20_000 }).toBe(true);
    const events = await readLog(page);
    const report = buildReport(scenario, sample, events, agentCalls);
    await mkdir(path.resolve('artifacts', 'local'), { recursive: true });
    const file = path.resolve('artifacts', 'local', `voice-report-${scenario}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    await writeFile(file, JSON.stringify(report, null, 2));
    test.info().annotations.push({ type: 'report', description: path.relative(process.cwd(), file) });
    expect(report.delegations.length, 'GPT-Live delegated at least one request').toBeGreaterThan(0);
  });
}
type LogEvent = { t: number; dir: string; type: string; delta?: string; delegation?: string; usage?: number; reason?: string };
async function readLog(page: Page): Promise<LogEvent[]> {
  return page.evaluate(() => (window as unknown as { __voiceLog: LogEvent[] }).__voiceLog ?? []);
}
/** Output transcript deltas after the first commentary was sent. Scenario C reads this to see whether a late reply is spoken. */
function outputAfterFirstCommentary(events: LogEvent[]): number {
  const sentAt = events.find(event => event.dir === 'out' && event.type === 'session.commentary.append')?.t;
  if (sentAt === undefined) return 0;
  return events.filter(event => event.dir === 'in' && event.type === 'session.output_transcript.delta' && event.t > sentAt).length;
}
/** The report of voice design section 11: event types, transcripts, delegation timing, used seconds and the cost estimate. */
function buildReport(scenario: string, sample: { durationS: number; sentences: string[] }, events: LogEvent[], agentCalls: Array<{ t: number; instruction: string }>) {
  const mic = events.find(event => event.type === 'mic.open');
  const speechEnd = mic ? mic.t + sample.durationS * 1000 : null;
  const delegations = events
    .filter(event => event.dir === 'in' && event.type === 'session.delegation.created')
    .map(event => ({ id: event.delegation ?? null, delayFromSpeechEndMs: speechEnd === null ? null : Math.round(event.t - speechEnd) }));
  const closed = events.find(event => event.dir === 'in' && event.type === 'session.closed');
  const usedSeconds = closed?.usage ?? null;
  const joined = (side: 'input_transcript' | 'output_transcript') => {
    const lines: string[] = [];
    let current = '';
    for (const event of events) {
      if (event.dir !== 'in' || event.type !== `session.${side}.delta`) continue;
      current += event.delta ?? '';
    }
    if (current) lines.push(current);
    return lines;
  };
  const types = [...new Set(events.filter(event => event.dir === 'in').map(event => event.type))];
  return {
    scenario,
    sentences: sample.sentences,
    sampleSeconds: sample.durationS,
    eventTypesSeen: types,
    inputTranscript: joined('input_transcript'),
    outputTranscript: joined('output_transcript'),
    delegations,
    agentCalls: agentCalls.map(call => ({ atMs: call.t, instruction: call.instruction })),
    commentariesSent: events.filter(event => event.dir === 'out' && event.type === 'session.commentary.append').map(event => event.delegation ?? null),
    outputDeltasAfterFirstCommentary: outputAfterFirstCommentary(events),
    usedSeconds,
    closeReason: closed?.reason ?? null,
    estimatedCostUsd: usedSeconds === null ? null : Number(estimateCost(usedSeconds, 0).toFixed(4)),
    note: 'delayFromSpeechEndMs is approximate: the speech end is the microphone opening plus the sample length.',
  };
}
