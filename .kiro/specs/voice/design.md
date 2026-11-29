# Voice: talking to the workbench with GPT-Live — Design

Requirement numbers (R) refer to `requirements.md`. Facts about GPT-Live come from `gpt-live-sources.md` and are marked **[S]** where that file says they were summarised and not read verbatim. The shapes below are sketches that show fields and names; they are not code to paste.

## 1. Approach

Voice is a front end in the browser. Three decisions shape it.

**The browser talks to GPT-Live directly; the server only signs the call.** The browser creates a WebRTC peer connection, and the server route turns the browser's SDP offer into a session by calling `POST /v1/live/sessions` with the key (R2). Audio never passes through our server. This keeps the server stateless (agent-harness R1), needs no WebSocket proxy and no new dependency, and puts the key in one place.

**Client delegation, orchestrated by the browser (R10, decision 1).** GPT-Live is told to delegate every task about the design to "the client". The only code that knows the project state is the browser (`App.tsx`), and the browser already runs the agent through `useAgentRun`. So the browser reads the transcript, waits for `session.delegation.created`, calls `useAgentRun.run(text)`, and sends the final reply back as `session.commentary.append`. The server does not know the voice session exists after the SDP exchange. The alternative, Responses delegation, would need a second tool layer at OpenAI.

**All logic is pure or injected, so Node unit tests cover it.** The repo's unit tests run in Node without jsdom. Every decision (transcript merging, request detection, commentary clipping, the session controller with its timers) lives in plain modules that take a `VoiceTransport`, a clock and a `runAgent` function as arguments. Only `webrtc-transport.ts` touches browser APIs, and it takes them as arguments too. React code is a thin hook and one presentational component, covered by e2e.

## 2. Module layout

**New files**

| File | Purpose |
|---|---|
| `shared/voice.ts` | Constants (model default, prices, limits, timings), `VoiceSessionRequestSchema`, `VoiceSessionResponseSchema`, `VoiceStatusSchema`, `VoiceErrorCode`, `estimateCost`. Imported by server and browser. |
| `shared/voice-events.ts` | Zod schemas for the inbound events the browser uses, `parseLiveEvent(raw)` (unknown types become `null`), builders for the outbound events. |
| `server/voice.ts` | `createVoiceService({ apiKey, model, fetcher, now })`: `status()`, `createSession(sdp, lang, signal)`, the upstream call, status mapping, the cost guard. No Express here. |
| `server/voice-instructions.ts` | `voiceInstructions(lang)`: the English instruction text of R17. |
| `server/i18n/voice.ts` | `VOICE_ERRORS = defineText(...)`: one sentence per error code, zh-TW and English. |
| `src/voice/text.ts` | `VOICE_TEXT = defineText(...)`: panel, notice, states, errors, transcript labels. |
| `src/voice/transcript.ts` | Pure: merges deltas into lines (R23). |
| `src/voice/request-detector.ts` | Pure: the end-of-request rule (R12, R13) with an injected clock. |
| `src/voice/commentary.ts` | Pure: builds and clips the commentary content (R15), and the fixed English sentences for "not heard", "replaced" and "failed". |
| `src/voice/session.ts` | The controller: owns phase, timers, pending request, idle and cap; takes `VoiceTransport`, `runAgent`, clock. |
| `src/voice/state.ts` | Pure reducer for what the panel shows: phase, muted, lines, notice or error code, elapsed seconds. |
| `src/voice/transport.ts` | The `VoiceTransport` interface and the error classes it throws. |
| `src/voice/webrtc-transport.ts` | The only file that uses `RTCPeerConnection`, `getUserMedia` and `fetch`; they come in through a `deps` argument. |
| `src/voice/notice-store.ts` | Reads and writes the agreement flag (same pattern as `src/i18n/lang-store.ts`). |
| `src/voice/useVoice.ts` | The hook: builds the controller once, feeds it the agent, exposes state and actions. |
| `src/voice/VoicePanel.tsx` | Presentational: button, notice, state, transcript, stop, mute. Props only. |
| `scripts/verify-real-voice.ts`, `scripts/make-voice-sample.ps1` | The opt-in real check's launcher and the sample-audio generator (§11). |
| `tests/unit/voice-*.test.ts`, `tests/e2e/fake-live.ts`, `tests/e2e/voice.spec.ts`, `tests/e2e/live-voice.spec.ts` | Tests (§11, §12). |

**Existing files that change**

| File | Change | Task |
|---|---|---|
| `server/app.ts` | `AppOptions.voice?: { apiKey?, model?, fetcher? }`; two routes (`GET /api/voice/status`, `POST /api/voice/session`) that call `server/voice.ts`. Nothing else. | 1 |
| `server/index.ts` | Reads `OPENAI_API_KEY` and `VOICE_MODEL`, passes them as `voice`. | 1 |
| `.env.example` | Documents `OPENAI_API_KEY` for voice and `VOICE_MODEL`. | 1 |
| `src/agent/useAgentRun.ts` | `run` returns `Promise<AgentRunOutcome>`; callers that ignore the value (`void agent.run(text)`) keep working. | 3 |
| `src/App.tsx` | One `useVoice` call, one `<VoicePanel>`; `pagehide` is handled inside the hook. | 3 |
| `src/styles.css` | A small block of rules for the panel. | 3 |
| `README.md`, `package.json` | The voice section; the script `verify:voice`. | 3 |

Nothing under `src/hands/`, `src/try-on/`, `src/scene/`, `shared/model.ts` or `shared/agent.ts` changes.

## 3. Constants and the price of a minute

All in `shared/voice.ts` (R38). Values marked "start value" are tuned by the real check.

| Constant | Value | Meaning |
|---|---|---|
| `VOICE_MODEL_DEFAULT` | `gpt-live-1.1` | The only snapshot listed. |
| `PRICE_ACTIVE_PER_MIN` | 0.05 | US dollars per minute while inference runs. |
| `PRICE_STANDBY_PER_MIN` | 0.02 | Per minute while inference is paused (WebRTC only). |
| `INIT_BILLED_S` | 15 | Billed at creation and credited against the duration. |
| `UPSTREAM_TIMEOUT_MS` | 15 000 | R7. |
| `CREATE_RATE_PER_MIN` | 6 | R8. |
| `SDP_MAX_BYTES` | 32 768 | R4. |
| `CONNECT_TIMEOUT_MS` | 15 000 | Wait for `session.started`. |
| `ICE_GATHER_TIMEOUT_MS` | 4 000 | After this the offer is sent with the candidates gathered so far. |
| `CLOSE_WAIT_MS` | 3 000 | R11. |
| `SETTLE_MS` / `SETTLE_MAX_MS` | 600 / 2 500 | R12 (start values). |
| `REQUEST_MAX_CHARS` | 4 000 | R12; matches the agent's instruction limit. |
| `COMMENTARY_MAX_TOKENS` | 450 | R15; the service allows 500 per append. Tokens are estimated (a character below U+0100 counts 0.25, any other 1.5). |
| `LINE_GAP_MS` / `MAX_LINES` | 1 500 / 40 | R23. |
| `IDLE_STOP_MS` | 120 000 | R35. |
| `SESSION_CAP_MS` / `CAP_WARN_MS` | 600 000 / 540 000 | R36. |
| `SERVICE_IDLE_TIMEOUT_S` | 30 | R37 [S]. |
| `LOST_GRACE_MS` | 5 000 | R33. |
| `RENDER_BATCH_MS` | 100 | R51. |

**Cost per minute** (P, M, W in `gpt-live-sources.md`): $0.05 per minute active, $0.02 per minute standby, billed per second. Creating the session bills 15 seconds up front, credited once the session runs. Backend work is billed separately; in Forgehand the agent runs on the user's own Codex, Claude or OpenAI setup and is not billed by the voice minutes.

| Case | Cost |
|---|---|
| The demo, 3 minutes | about $0.15 |
| A forgotten session (30 s active, then standby until the 120 s auto-stop) | about $0.06 |
| One session at the 10-minute cap | at most $0.50 |
| Real check, scenario A / all three | about $0.10 / about $0.25 (estimates) |

`estimateCost(activeSeconds, standbySeconds)` exists for the real check's report. The UI shows elapsed time and the service's `usage.seconds`, not a dollar amount; the dollar figure is in the notice and the README.

## 4. Data shapes

### Server route

```
POST /api/voice/session   body  { sdp: string }                          (strict; starts with "v=0"; <= 32 kB)
                          200   { sdp: string }                          (the answer)
                          error { error: { code, message } }             (R9)
GET  /api/voice/status    200   { configured: boolean, model: string }
```

The upstream request (R2, R3; the field names come from `gpt-live-sources.md`):

```
POST https://api.openai.com/v1/live/sessions
Authorization: Bearer <OPENAI_API_KEY>
{ session: { model, instructions, delegation: { type: "client" }, store: false,
             /* [S] */ idle_timeout_s: 30 },
  transport: { type: "webrtc", sdp } }
```

The service answers 201 `{ session: { id }, transport: { type: "webrtc", sdp } }`. The route validates this with Zod, returns only `sdp`, and drops `session.id` (the browser has no use for it, and nothing logs it). `audio.format` is omitted (WebRTC). `audio.output.voice` is omitted, so the default voice `marin` is used. `delegation.acknowledgement_delay_ms` (the service's example sets 800) is **not** set until the implementation task confirms what it does and where it goes.

### Events

Inbound, validated by `shared/voice-events.ts` (loose objects; only the listed fields are read):

| Type | Fields read | Used for |
|---|---|---|
| `session.started` | none | leave "connecting" |
| `session.input_transcript.delta` | `delta`, `start_ms`, `end_ms` | the user's line and the request buffer |
| `session.output_transcript.delta` | `delta`, `start_ms`, `end_ms` | the model's line; "speaking" |
| `session.delegation.created` | `delegation.id`, `delegation.target`, `offset_ms` | the request trigger |
| `session.commentary.appended` | `client_event_id` | match the ack (log nothing) |
| `session.input_audio.muted` / `unmuted` | none | confirm mute state |
| `session.closed` | `usage.seconds`, `reason` | end; used time |
| `error` | `client_event_id`, a code if present | R34 [S] |
| `session.paused` / `session.resumed` / `session.usage.updated` | none | ignored in the first version [S] |

Outbound (each carries a fresh `client_event_id`):

| Type | Fields |
|---|---|
| `session.commentary.append` | `delegation_id`, `content` |
| `session.instructions.append` | `delegation_id: null`, `content` (R18) |
| `session.input_audio.mute` / `unmute` | none |
| `session.close` | none |

`start_ms` and `end_ms` are read as session time in milliseconds (assumption, to recheck); whether `delta` is an increment (assumed) or the full text so far decides how `transcript.ts` joins. The implementation task checks this on the first real run's report and the unit tests pin the assumption in one place.

### Browser state

```
TranscriptLine  { id: number, side: 'user' | 'assistant', text: string, startMs: number, endMs: number }

VoicePhase      'off' | 'notice' | 'checking' | 'connecting' | 'live' | 'stopping'

VoiceState      { phase, muted: boolean,
                  activity: 'idle' | 'speaking' | 'working' | 'waiting',   // only meaningful in 'live'
                  lines: TranscriptLine[],
                  message: { kind: 'error' | 'info', code: VoiceMessageCode } | null,
                  elapsedS: number, usedS: number | null, capWarning: boolean }

VoiceMessageCode  'not_configured' | 'no_access' | 'limit' | 'busy' | 'mic_denied' | 'mic_missing'
                | 'unsupported' | 'connect_timeout' | 'unavailable' | 'connection_lost' | 'service_error'
                | 'stopped_idle' | 'stopped_cap' | 'run_cancelled'
```

The panel's visible state (R22) is derived: `listening` is `live`, not muted, activity `idle`; `muted` is `live` with `muted`; the others are the phases and activities by name. The controller emits codes only; `VoicePanel` turns a code into a sentence through `VOICE_TEXT[lang]`, so the language switch changes the message without new events.

```
VoiceTransport  { start(signal): Promise<void>      // mic, peer, offer, answer, resolves after session.started
                  send(event): void
                  setMicEnabled(on: boolean): void
                  close(): Promise<void>            // idempotent; stops tracks, closes channel and peer
                  onEvent(handler), onClosed(handler)   // channel closed or peer failed (after the grace time)
                }

AgentRunOutcome { status: 'done', reply } | { status: 'error', message } | { status: 'cancelled' } | { status: 'busy' }
```

`status: 'busy'` is what `run` returns instead of the silent `return` it has today when a run is active; the controller treats it as "hold the request". The hook does not call `run` while `agent.active` is true, and the controller also reacts to the agent becoming idle (`onAgentIdle()`), so a typed run's end releases a held voice request.

## 5. Connection flow

```
User presses the voice button
 1. phase 'off'. If the notice was never accepted: phase 'notice'; "agree and start" saves the flag.
 2. phase 'checking': GET /api/voice/status.            not configured -> message not_configured, phase 'off'. (no microphone yet)
 3. getUserMedia({ audio: { echoCancellation, noiseSuppression, autoGainControl } })   mic prompt happens here.
 4. pc = new RTCPeerConnection(); add the mic track; pc.ontrack -> <audio autoplay>.srcObject.
 5. channel = pc.createDataChannel('oai-events')        BEFORE the offer (W).
 6. offer = createOffer(); setLocalDescription(offer); wait for ICE gathering (at most 4 s).
 7. POST /api/voice/session { sdp }  with Accept-Language    error body -> message by code; release everything.
    Server: validate, cost guard, status check, build session, POST /v1/live/sessions, return { sdp }.
 8. setRemoteDescription({ type: 'answer', sdp }).
 9. Wait for 'session.started' on the channel (15 s)    timeout -> connect_timeout; release everything.
10. phase 'live'; start the elapsed timer, the idle timer and the cap timer.
```

The browser sends nothing on the channel before `session.started` and never sends `session.start` or `session.input_audio.append` (R11). Step 3 sits after step 2 so that a missing key never asks for the microphone. Any failure in steps 3 to 9 calls `transport.close()`, which stops the tracks and closes the channel and peer, then the controller sets the message and phase `off`.

Stop, auto-stop, cap and `pagehide` all go through one `controller.stop(reason)`:

```
stop(reason): phase 'stopping'; cancel the voice-started run if any (R30); drop the pending request;
              send session.close; wait for session.closed (at most 3 s) and take usage.seconds;
              transport.close(); clear every timer; phase 'off'; message by reason (info for idle/cap).
```

The peer or channel dropping first (R33) skips the `session.close` wait, ends with `connection_lost`, and shows no used time.

## 6. Delegation flow and the end of a request

```
user speaks
  session.input_transcript.delta ...        -> transcript line (user) and request buffer; idle timer restarts
  session.delegation.created {id}           -> detector: delegation seen, start/continue the quiet wait
  [600 ms with no new input delta, or 2.5 s since the delegation event]
  detector fires { delegationId, text }
      text empty            -> commentary "could not tell what was asked" (R13); no run
      agent busy            -> hold as the pending request (replace an older one, with a "replaced" commentary) (R16)
      else                  -> activity 'working'; outcome = await runAgent(text)
  outcome done              -> commentary "Result: <reply>"   clipped to 450 tokens (R15)
  outcome error             -> commentary "The request could not be completed: <message>"
  outcome cancelled         -> commentary "cancelled" if the user cancelled in the agent panel; nothing if voice is stopping (R15)
  agent idle again          -> if pending: run it
GPT-Live receives the commentary and says the result aloud (session.output_transcript.delta -> assistant line)
```

**Why these two conditions (R12).** The service has no event for "the user finished". The delegation event says the model has decided that a task was handed over, and it does not contain the task text. The transcript is the only source of the words. Transcription may lag the delegation event, so the detector waits until the input transcript has been quiet for 600 ms, and gives up waiting at 2.5 s after the delegation event. If speech continues after the event (the user keeps talking), the text of that continuation joins the request until the quiet time passes. Text that arrives after the request closed belongs to the next request.

**What can go wrong, and what the real check will tell.** (1) GPT-Live may not delegate a short, plain request. Fix by instruction wording; if that fails, decision 2(b). (2) The transcript may arrive later than 2.5 s. Fix by raising `SETTLE_MAX_MS`. (3) The model may delegate twice for one sentence (each id is handled once, but two ids would make two runs). The detector merges two delegation events that arrive before any text is taken, and the check counts duplicates. (4) A commentary after a long run may not wake a standby session [S]. Scenario C tests it.

**Commentary content (R15).** English, fixed wrapper, then the agent's own text:

```
Result of the user's request: <final reply>                            (done)
The request could not be completed. Tell the user: <sanitized message>   (error)
The request was replaced by a newer one. Do not report on it.            (replaced)
The user cancelled the request. Do not report a result for it.           (cancelled in the agent panel)
No request text was heard. Ask the user to repeat what they want to do.  (empty)
```

The reply is the agent's text in the UI language and may contain Chinese; the wrapper stays English because the service is told to speak the user's language. `COMMENTARY_MAX_TOKENS` is estimated by a character rule, not a tokenizer (no dependency); the cut is made at the last sentence end before the limit.

## 7. UI

`VoicePanel` is a `<section>` with `data-testid="voice-panel"` placed after the agent panel in the control column (decision 11). Its parts:

| Element | `data-testid` | Notes |
|---|---|---|
| Voice button (toggle) | `voice-toggle` | Starts when off; label "Start voice" / "Stop voice" in the page language. `aria-pressed` mirrors live. |
| Notice | `voice-notice` | Inline block, not a modal: text, "agree and start", "cancel". Focus moves to "agree and start". |
| State line | `voice-state` | `role="status"` `aria-live="polite"`: the derived state of R22 plus the elapsed time. |
| Mute | `voice-mute` | `aria-pressed`; visible only while live. |
| Transcript | `voice-transcript` | `<ol>`; each line `data-side="user" | "assistant"`; plain text; scrolls to the newest line. |
| Message | `voice-message` | Errors with `role="alert"`, infos as a plain note (idle stop, cap, cancelled run). |
| Reminder | in `voice-state` | While live: "Your voice is being sent to OpenAI." |

The panel has no dependency on the agent panel's markup. While `agent.active`, the agent panel disables its form as today; the voice panel keeps working (the user can still stop or mute).

The notice text (English, both languages exist in `text.ts`): "While voice is on, your voice is sent to OpenAI to understand you and to answer. OpenAI bills voice by the minute (about $0.05 a minute while active). Your camera image is never sent. The conversation is not saved. Chinese is experimental." The zh-TW version carries the same facts; both are placeholders for english-ui's review.

## 8. Interplay with the rest of the app

| Part | How voice interacts |
|---|---|
| Agent run | Same `useAgentRun`. Voice calls `run(text)`; the agent panel shows the instruction, log and reply. Cancel in the agent panel cancels a voice run too: the outcome is `cancelled`, and the controller sends one short "cancelled" commentary for that delegation so GPT-Live does not wait forever (R15, §13 risk 5). Stopping voice sends nothing, because the session is closing. |
| Typed run active | A request that closes during it is held (R16). When `agent.status` leaves `running`, the hook calls `controller.onAgentIdle()`. |
| `disabled` (generate or edit in progress) | The hook reports `canRun() = !agent.active && !disabled`; otherwise the request is held. |
| Camera, 手勢, 試戴 | Not touched. `startCamera` keeps `audio: false`; `webrtc-transport` asks for `audio` only. The hand pipeline's pinch targets stay an empty list for the voice controls (R26): `useHandControl` passes `[]` as screen targets today, and no voice element registers itself. |
| Language | The hook passes `lang` to `run` through `useAgentRun`'s options (unchanged) and to the controller. A switch while live calls `controller.notifyLanguage(lang)`, which sends the one `instructions.append` (R18). Strings follow `useLang()`. |
| Undo | Voice changes arrive as agent state events, one undo step each, as for typing. |
| `/api/status` | Unchanged. Voice has its own status route, so existing tests of `/api/status` need no edit. |

## 9. Errors

| Where | Condition | Code | Message source | After |
|---|---|---|---|---|
| Server | no key | `VOICE_NOT_CONFIGURED` | `server/i18n/voice.ts` | status says `configured: false`; session route 503 |
| Server | upstream 401 | `VOICE_NOT_CONFIGURED` | same | |
| Server | upstream 403 or 404 | `VOICE_NO_ACCESS` | same | |
| Server | upstream 429 | `VOICE_LIMIT` | same | |
| Server | cost guard | `VOICE_BUSY` | same | |
| Server | other status, network, time-out, bad answer | `VOICE_UNAVAILABLE` | same | |
| Browser | `getUserMedia` `NotAllowedError` or `SecurityError` | `mic_denied` | `src/voice/text.ts` | phase off, nothing opened |
| Browser | `NotFoundError`, `NotReadableError`, `OverconstrainedError` | `mic_missing` | same | |
| Browser | no `RTCPeerConnection` or no `getUserMedia` | `unsupported` | same | |
| Browser | no `session.started` in 15 s | `connect_timeout` | same | everything released |
| Browser | channel closed or peer `failed` for 5 s | `connection_lost` | same | transcript kept |
| Browser | service `error` event | `service_error` | same | session continues |
| Browser | idle 120 s / cap 10 min | `stopped_idle` / `stopped_cap` | same | info, not an error |

The browser shows the server's `message` for a server code (it is already in the page language, as `errorMessageFromBody` does for `/api/agent`) and its own table for the rest. No message includes an event body, an SDP or a key.

## 10. Language

Instructions are English and add one line from `Accept-Language`: "The workbench is shown in English." or "The workbench is shown in Traditional Chinese." The model is told to answer in the language the user speaks. English is the demo language and the only claim (R40). Chinese is allowed and labelled experimental (R41, decision 8); `gpt-live-sources.md` found no statement that Chinese is recognised and Chinese is absent from the voice table, so scenario B measures it: whether the part names (電池, 電路板, 震動馬達) and numbers come back right in `session.input_transcript.delta`, and whether the spoken answer is intelligible. Until the user has the numbers, the README says "English".

## 11. Test strategy

**The default suite (no network, no key).**

| File | Covers |
|---|---|
| `tests/unit/voice-shared.test.ts` | Schemas accept and reject; `estimateCost`; constants consistent (`SETTLE_MAX_MS` above `SETTLE_MS`, cap above idle, warning before cap); `parseLiveEvent` ignores unknown types and malformed JSON. |
| `tests/unit/voice-server.test.ts` | R2 to R9 with `supertest` and a fake `fetcher`: the upstream URL, header and body; the answer reduced to `{ sdp }`; each status mapping; no key means no fetch call; the key, the SDP and upstream error text never appear in any response body, header or console output; the rate guard and the in-flight guard; origin rejection; messages follow `Accept-Language`. |
| `tests/unit/voice-transcript.test.ts` | Delta joining, speaker change, gap, line cap, Chinese text without spaces, no mutation of earlier lines. |
| `tests/unit/voice-request-detector.test.ts` | The quiet wait, the restart on new text, the 2.5 s limit, empty text, a repeated id, the 4000-character tail, two delegations before a take. |
| `tests/unit/voice-commentary.test.ts` | Wrappers, clipping at a sentence end, the token estimate for English and Chinese, no raw JSON passes through. |
| `tests/unit/voice-controller.test.ts` | With a fake transport, fake clock and fake `runAgent`: start success and each failure; transcript; delegation to run to commentary with the right `delegation_id` and a unique `client_event_id`; held and replaced requests; stop (with and without `session.closed`); mute; idle stop (activity, a running agent and a pending request reset it); cap and warning; connection lost; service error; language notice; one release test per path (R50). |
| `tests/unit/voice-transport.test.ts` | `webrtc-transport` with fake `RTCPeerConnection`, `getUserMedia` and `fetch`: the order (microphone, track, channel before offer, ICE wait with its cap, POST, answer, wait for `session.started`), no `session.start` or `session.input_audio.append` ever sent, tracks stopped on every failure, error mapping, the `Accept-Language` header. |
| `tests/unit/voice-text.test.ts` | Both languages have the same keys (compile-time through `defineText`) and the prices in the notice come from the constants. |
| `tests/unit/voice-boundary.test.ts` | Files under `src/` never mention `OPENAI_API_KEY`, `api.openai.com` or an `Authorization` header; `src/voice/` and `src/hands/` do not import each other. |

**E2E with a fake peer (`tests/e2e/fake-live.ts`, `tests/e2e/voice.spec.ts`).** `installFakeLive(page)` adds an init script that replaces `window.RTCPeerConnection` with a scripted class: `createDataChannel` returns a channel object, `createOffer`, `setLocalDescription` and `setRemoteDescription` resolve, ICE gathering reports complete, and `window.__live` exposes `emit(event)` and the list of events the page sent. The spec routes `/api/voice/status`, `/api/voice/session` and `/api/agent` (a scripted SSE stream). Cases:

1. Nothing happens on load: no `/api/voice/*` request and no audio `getUserMedia` call.
2. First press shows the notice; "cancel" leaves everything off; "agree and start" saves the flag, and a second press skips the notice.
3. The demo path: `session.started` then listening; input deltas "a smart bracelet with a battery, a PCB and a haptic motor"; `session.delegation.created`; the page calls `/api/agent` with that text and the `Accept-Language` header; the page sends `session.commentary.append` with the delegation id and the scripted reply; output deltas appear as an assistant line; the agent panel shows the same run.
4. A second command while the first run is slow is held, then runs.
5. Stop sends `session.close`, then the panel shows off and the fake microphone track is ended.
6. Mute sends the event and disables the track.
7. Errors: status says not configured; session route returns `VOICE_NO_ACCESS`; the microphone is denied (the init script rejects `getUserMedia` with `NotAllowedError`); no `session.started`; the channel closes mid-session.
8. Idle auto-stop and the cap, with shortened timings through a test-only query parameter (`?voice-timings=`) that `useVoice` reads only when `import.meta.env.MODE` is not `production` (see §13, risk 6).
9. Interplay: with the fake camera on and 手勢 on, starting voice leaves both on and the camera request has `audio: false`; turning the camera off does not end voice; a voice-started "wear" run whose scripted tool result says the camera is off shows that reply.
10. Language: the page in English shows English panel text; switching the language (with `?lang`/the existing switch visibility rule) while live sends one `session.instructions.append`.
11. The existing `agent-panel.spec.ts` still passes.

**The real check (opt-in, costs money).** `tests/e2e/live-voice.spec.ts` runs only with `RUN_LIVE_VOICE=1` (the same gate as `live-cli.spec.ts`). `scripts/verify-real-voice.ts` is the only intended way to start it: it prints the cost estimate and exits unless `--confirm` is given, sets `RUN_LIVE_VOICE=1` and `PLAYWRIGHT_GPU=1`, generates the sample WAV files with `scripts/make-voice-sample.ps1` (Windows `System.Speech`, written to `artifacts/local/voice/`, git-ignored, with a second of silence at the end), and starts Playwright with `shell: false`. The spec launches Chromium with `--use-file-for-fake-audio-capture=<wav>%noloop` (**recheck** the flag and the `%noloop` suffix; `launchOptions.args` set in `test.use` replace the config's, so the config's fake-device flags are repeated), loads the real server on 5197/8797 with the key from the server's own environment, stubs `/api/agent` with a scripted stream, presses the voice button, waits for the transcripts and the commentary round trip, stops, and writes the JSON report. It never prints the key. The Kiro session that writes it does not run it (R45).

## 12. File ownership

Other Kiro sessions work in this working tree at the same time (`english-ui`, `workbench-ui`, `body-fit`, `design-fidelity` and `agent-platform` have open tasks).

| This spec creates (only its sessions edit them) | Shared files this spec edits (other specs edit them too; run `git status --short <file>` first) |
|---|---|
| `shared/voice.ts`, `shared/voice-events.ts`, `server/voice.ts`, `server/voice-instructions.ts`, `server/i18n/voice.ts`, `src/voice/**`, `scripts/verify-real-voice.ts`, `scripts/make-voice-sample.ps1`, `tests/unit/voice-*.test.ts`, `tests/e2e/fake-live.ts`, `tests/e2e/voice.spec.ts`, `tests/e2e/live-voice.spec.ts`, `.kiro/specs/voice/**` | `server/app.ts`, `server/index.ts`, `.env.example`, `src/App.tsx`, `src/styles.css`, `src/agent/useAgentRun.ts`, `README.md`, `package.json` |

Not edited by this spec, and handed to the reviewer after the user agrees (decision 10): `.kiro/steering/hackathon.md` and `tech.md` (the list of scripts that may call a real back end), `.kiro/steering/product.md` (the privacy line), `.kiro/hooks/README.md`.

## 13. Risks

1. **GPT-Live may not delegate the way the demo needs.** Delegation is the model's choice, driven by the instructions. Mitigation: explicit instructions (R17), scenario A of the real check, decision 2(b) as the fallback. This is the largest unknown, and it can only be settled by one real run before the demo.
2. **Transcription lag.** If the user's words arrive more than 2.5 s after the delegation event, requests are empty or cut. Mitigation: the constants are start values; the report gives the real delays.
3. **Echo and false interruptions.** Full duplex plus speakers can make the model hear itself. Mitigation: echo cancellation constraints, the README advises a headset, the demo should use one.
4. **CPU on the 2-core laptop.** WebRTC (Opus, DTLS) beside MediaPipe could lower the hand rate. Mitigation: batched rendering (R51), a manual measurement in Task 3, no promise.
5. **The model waits for a commentary that never comes.** After a cancel or a connection loss, GPT-Live may keep waiting. Mitigation: a run cancelled in the agent panel sends one short "cancelled" commentary (R15); a Stop sends nothing because the session is closing; the idle stop ends a stuck session at 120 s.
6. **Test-only timing override.** E2E must shorten the 120 s and 10 min timers. The controller takes its timings as an argument with the constants as defaults; the hook passes overrides only when `import.meta.env.MODE` is not `production`. Nothing user-visible changes; the unit test checks the override is ignored in production mode.
7. **`[S]` facts.** `idle_timeout_s`, `session.paused` and `resumed`, `error`, `usage.updated`, `store` semantics. Mitigation: the implementation tasks recheck them (§14) before using them.
8. **Billing surprise.** A session that outlives its page (a crash) is billed by the service until its own idle logic ends it. Mitigation: `session.close` on `pagehide`, the service-side idle timeout, and the notice states the per-minute price.
9. **Shared-file conflicts.** `src/App.tsx` and `src/styles.css` are edited by several specs. Mitigation: one `useVoice` call and one component in `App.tsx`, a single CSS block, `git status` before the first edit.
10. **Quota and access.** The key's project may lack GPT-Live access, or the concurrent-session limit may be low (`gpt-live-sources.md`: limits Build 50, Launch 300, Grow 500, from an earlier note; free tier "not supported"). Mitigation: the `VOICE_NO_ACCESS` and `VOICE_LIMIT` messages; the user checks the account before the real check.

## 14. Items the implementation tasks must recheck, and what the real check must record

Recheck against the official pages listed in `gpt-live-sources.md` (reading them is allowed; calling the API is not):

- the place and effect of `idle_timeout_s` and of `delegation.acknowledgement_delay_ms`;
- the shape of the `error` event, `session.paused` and `session.resumed`, and `session.usage.updated`;
- whether `delta` is an increment, and the meaning of `start_ms`, `end_ms` and `offset_ms`;
- whether `session.close` needs fields, and the fields of `session.closed.usage`;
- the status code the service returns for a project without GPT-Live access;
- the live prompting guide and the WebSocket guide were not read; the prompting guide may change how R17's text should be written.

The real check records, and the reviewer copies here after the user's run: (a) whether `session.delegation.created` fired for each demo sentence and for the follow-up command; (b) the delay from the last input delta to the delegation event, and from the commentary append to the first output delta; (c) the English transcript of the demo sentence; (d) the zh-TW transcript of the sample sentence (R41); (e) whether a commentary after a stub run longer than 30 s was spoken; (f) the used seconds and the estimated cost; (g) the status code seen for an account without access, if the user's account allows testing it.

Measured results: **none yet.**
