# Voice: talking to the workbench with GPT-Live — Requirements

> Status: draft for review, written after the verified facts of 2026-11-30 (`gpt-live-sources.md`), from `docs/VISION.md` §3.4 and the C15 row, the spec `agent-harness`, and the code on `main` at `3093d7a` (`server/app.ts`, `server/provider.ts`, `server/index.ts`, `src/agent/useAgentRun.ts`, `src/agent/AgentPanel.tsx`, `src/App.tsx`). The numbered decisions at the end need the user's answer before the tasks start; `design.md` and `tasks.md` already follow the recommendations. Facts marked **[S]** in `gpt-live-sources.md` come from a model-made summary and must be rechecked by the implementation task before code depends on them. Nothing in this spec was tested against the real service. No OpenAI API was called while writing it.

## Overview

Today the user types to the agent. This spec adds a voice front end: the user presses a voice button, speaks, and OpenAI **GPT-Live** (model `gpt-live-1.1`, full-duplex speech in and speech out) answers aloud. The first use is the demo video: the user says "a smart bracelet with a battery, a PCB and a haptic motor", the existing agent builds it, and GPT-Live tells the user what happened; later commands ("explode it", "join these parts", "make it fit my wrist") go the same way.

The voice layer does no design work. GPT-Live listens, talks and decides when the user has handed over a task. The existing agent run (`/api/agent`, `useAgentRun`, the registered tools) does all the work, exactly as when the user types. The voice model has no Forgehand tools of its own.

Three parts make this work:

1. **A connection.** The browser opens a WebRTC connection to GPT-Live: the microphone goes out on an audio track, the model's voice comes back on another, and JSON events travel on a data channel named `oai-events`. The API key never leaves the server. A new server route receives the browser's SDP offer, adds the key, forwards it to `POST /v1/live/sessions`, and returns the SDP answer.
2. **Client delegation.** GPT-Live is told to hand every request about the model to the app (`delegation: { type: "client" }`). The browser collects the user's words from `session.input_transcript.delta`, starts the agent run when GPT-Live signals a delegation (`session.delegation.created`), and sends the agent's final reply back with `session.commentary.append`. GPT-Live then says it aloud in its own words. In this mode "the client" is the browser, because the project state lives there (agent-harness R1).
3. **A small voice panel.** A button (off by default), a visible "listening" state, a live transcript of both sides, stop and mute, and a notice before the first start that the user's voice is sent to OpenAI.

The service bills **per minute** ($0.05 active, $0.02 standby), so idle time, a session cap and clean shutdown are part of the feature, not extras.

## Goals

- The demo path works end to end: press, speak a design, see the agent build it, hear the answer; then give two or three more spoken commands.
- The API key stays on the server and is never in the browser, a log or an error message.
- Voice reuses the existing agent run unchanged in behaviour. Anything the agent can do by typing, it can do by voice, and nothing more.
- The user always knows when the microphone is open, and can stop it.
- A forgotten session cannot run up a bill: it stops itself.
- The default test suite never calls OpenAI and never needs a key. One opt-in check measures the real service and spends money only when the user runs it.

## Out of scope

- **Responses delegation** (GPT-Live calling a model and tools configured at OpenAI). It would duplicate the harness, send project data to OpenAI, bill extra, and ignore the Codex and Claude back ends (decision 1).
- **WebSocket transport.** The WebSocket guide was not read (`gpt-live-sources.md`); WebRTC is the recommended browser transport.
- **Voice-driven cancel of an agent run** ("stop that"), push-to-talk, wake words, and choosing a voice. The default voice `marin` is used.
- **Spoken narration of agent progress** while a run is going (the agent's status notes). The user sees progress in the agent panel; GPT-Live speaks the result. This can be added later without changing the connection.
- **Auto-reconnect** after a lost connection, and restoring voice after a page reload. A session starts only when the user presses the button.
- **Camera, hand and try-on changes.** Voice does not open the camera, change the 手勢 switch or start 試戴. The rules of `agent-harness` R14 (`wear_on_arm` never starts the camera) still apply.
- **Saving recordings or transcripts.** Transcripts live in the page only. `store` is `false` in the session request.
- **A new npm dependency** (requirement 46).
- **Server-side speech-to-text, browser speech recognition and text-to-speech.** VISION §3.4 names them as the alternatives; this spec chooses the realtime API.
- **Making voice reachable by hand.** The voice button is not a hand-pinch target (requirement 26).

## Functional requirements

Priority marks: **P0** is what the demo needs, **P1** is built in the same tasks but the demo does not break without it. Nothing is planned as P2; only the user decides cuts.

### Connection and server route

1. **Transport.** The browser uses one WebRTC peer connection to GPT-Live with: the microphone as an outgoing audio track, the model's voice as an incoming audio track played through an `<audio>` element, and one data channel labelled `oai-events` that is created **before** the SDP offer. There is no WebSocket path. (P0)
2. **The key stays on the server.** The browser sends its offer to a new route `POST /api/voice/session` with body `{ sdp }`. The server adds `Authorization: Bearer <key>` and forwards the offer to `POST https://api.openai.com/v1/live/sessions`, then returns `{ sdp }` with the SDP answer. The key is never sent to the browser. GPT-Live returns no ephemeral key, so none exists to send. (P0)
3. **The server owns the session settings.** The server builds the `session` object: `model`, `instructions` (requirement 17), `delegation: { type: "client" }`, `store: false`, and the idle timeout of requirement 37. The browser can send only the SDP offer, so it cannot change the model, the instructions or the delegation mode. (P0)
4. **Request validation.** The body is a strict object `{ sdp: string }`; `sdp` must start with `v=0` and be at most 32 kB. Anything else is `400 INVALID_REQUEST`. (P0)
5. **Status.** `GET /api/voice/status` returns `{ configured: boolean, model: string }` and nothing secret. The browser calls it when the user presses the button, before the microphone opens, so a missing key never costs a microphone prompt. (P0)
6. **Configuration.** The key is `OPENAI_API_KEY`, read in `server/index.ts` and passed to `createApp` as an option. It is read **independently of `MODEL_PROVIDER`**: the default provider is `codex`, which uses no API key, and voice must still work when the user sets only the key. `VOICE_MODEL` is optional and defaults to `gpt-live-1.1`. Without a key, only voice reports "not configured"; every other feature works as before. `.env.example` documents both names. (P0)
7. **Upstream limits.** The call to `/v1/live/sessions` has a 15-second time limit and is aborted if the browser request is closed. (P0)
8. **Cost guard on the route.** At most one session creation is in flight, and at most six are accepted per minute; more get `429 VOICE_BUSY`. The existing origin check (loopback origins only) applies to the new routes. (P0)
9. **Errors.** The route answers with `{ error: { code, message } }`. `message` is a sanitized sentence in the language of `Accept-Language` (table in `server/i18n/voice.ts`). The codes and their causes:
   - `VOICE_NOT_CONFIGURED` (503): no key, or the service answered 401.
   - `VOICE_NO_ACCESS` (403): the service answered 403 or 404 (the project has no GPT-Live access, or the model is unknown).
   - `VOICE_LIMIT` (429): the service answered 429 (concurrent-session or rate limit).
   - `VOICE_BUSY` (429): the cost guard of requirement 8.
   - `VOICE_UNAVAILABLE` (502 or 504): any other status, a network failure, a time-out, or an answer that fails validation.
   - `INVALID_REQUEST` (400): requirement 4.
   The upstream response body, the key, the SDP, and any transcript are never returned and never logged. Which status the service really uses for "no access" is not verified; the real check (requirement 44) records it. (P0)

### Session and delegation

10. **Client delegation through the existing agent run.** The browser takes the user's words from `session.input_transcript.delta`, runs them through `useAgentRun.run` (the same function, route and tools as the typed instruction), and sends the result back with `session.commentary.append` (requirement 15). The voice model has no tools. (P0)
11. **Session protocol.** The browser never sends `session.start`; it waits for `session.started` on the data channel before showing "listening". It never sends `session.input_audio.append` (audio travels on the media track) and omits `audio.format`. To end, it sends `session.close`, reads until `session.closed` (at most 3 seconds), then closes the data channel, the peer connection and the microphone tracks. (P0)
12. **End of a request.** GPT-Live sends no event that marks a finished turn. A request is therefore closed by two conditions together: (a) a `session.delegation.created` event arrived, which means GPT-Live decided the user handed over a task; (b) the input transcript has been quiet for 600 ms (any new `session.input_transcript.delta` restarts the 600 ms, and the wait never exceeds 2.5 s after the delegation event). The request text is all the user's transcript since the previous handled request, trimmed; if longer than 4000 characters, the last 4000. The event does not contain the task text (`gpt-live-sources.md`), which is why the transcript is kept. These numbers are starting values; the real check measures them (requirement 44). (P0)
13. **One run per delegation.** Each delegation id is handled once; a repeated id is ignored. If the collected text is empty after the wait, no agent run starts; the browser sends one commentary asking GPT-Live to tell the user it did not catch the request. (P0)
14. **Same path as typing.** The run uses the current workbench snapshot, the bounded history of turns, and the UI language (`Accept-Language`), and it appears in the agent panel with its log and reply like a typed run. While it runs, the manual controls are disabled as agent-harness R27 requires. (P0)
15. **The result goes back as commentary.** When the run ends, the browser sends one `session.commentary.append` with the delegation id. Its content is a short English wrapper plus the agent's final reply (or the sanitized error message), clipped to about 450 tokens at a sentence boundary (the service allows 500 tokens per append). The content comes only from the final reply or the error text of the run, never from raw tool results, tool arguments or model JSON. A run cancelled in the agent panel sends one short English line saying it was cancelled, so GPT-Live does not wait for an answer that will not come. A run cancelled because the user stopped voice sends nothing, because the session is closing. (P0)
16. **A run is already active.** If an agent run is active when a request closes (a voice run, a typed run, or a generate or edit started from the old forms), the request is held as the single pending request and starts when the agent is free. A newer request replaces an older pending one; the replaced one gets a short commentary saying it was replaced. The user sees "waiting" in the voice panel. (P0, decision 3)
17. **Instructions for the voice model.** The server holds the instruction text (English, below 16,384 tokens). It says: you are the voice of the Forgehand 3D workbench; every request to create, change, inspect, explode, join, wear, fit or export a design is delegated to the app, and you must wait for its commentary before saying what happened; never invent parts, sizes or results; answer in one or two short sentences; if the commentary reports a failure, say so plainly; speak the language the user speaks, and the workbench's language (from `Accept-Language`) when it is unclear; small talk may be answered directly. (P0)
18. **Language switch while live.** If the user changes the UI language during a session, the browser sends one `session.instructions.append` with `delegation_id: null` that names the new language; it does not reconnect. (P1)

### The voice panel

19. **Off by default.** On page load, and until the user presses the voice button, the page does not open the microphone, does not request `/api/voice/*`, and holds no connection. (P0)
20. **Notice before the first start.** The first press shows a notice in the page language: the user's voice is sent to OpenAI while voice is on, the service bills by the minute (the price comes from one constant, requirement 38), the camera image never leaves the browser, and the transcript is not saved. The buttons are "agree and start" and "cancel". Agreement is remembered in the browser (`forgehand.voice.notice.v1` in `localStorage`); if storage is blocked, the notice shows on every start. (P0)
21. **The microphone opens only on the press.** The microphone is requested inside the press handler, after the notice is accepted and after `GET /api/voice/status` reported `configured: true`, with echo cancellation, noise suppression and automatic gain control requested. (P0)
22. **Visible states.** The panel shows, as text and not by colour alone, one of: off, asking to connect, connecting, listening, speaking (GPT-Live is talking), working (the agent is running a voice request), waiting (a request is held, requirement 16), muted, stopping. The status is a polite live region. (P0)
23. **Live transcript.** Both sides are shown as lines labelled with the speaker, as plain text (never HTML). Consecutive deltas of one speaker join into one line; a change of speaker, or a gap of more than 1.5 s between deltas of one speaker, starts a new line. At most the last 40 lines are kept. The transcript stays visible after stop, until the next start, so the user can read the last exchange. It is never saved or sent anywhere else. (P0)
24. **Stop and mute.** Stop ends the session (requirement 11). Mute switches the microphone off without ending the session: the track is disabled locally (so no audio is sent) and `session.input_audio.mute` is sent; unmute reverses both. The mute button reports its state with `aria-pressed`. (P0)
25. **Elapsed time and used time.** While live, the panel shows the elapsed time; after `session.closed`, it shows the used seconds from `usage.seconds` when present. (P1)
26. **Not a hand target.** The voice controls are not registered as hand-pinch targets. A pinch must never open the microphone or start a billed session. (P0)
27. **Typing keeps working.** A voice failure, or a session that is off, never disables the agent panel or any other control. A typed run and a voice run share the one-run rule of `useAgentRun`. (P0)

### Interplay with what exists

28. **Camera, hands and try-on are independent.** The microphone is a separate audio-only request; the camera's request stays `audio: false`. Voice does not read or change the camera state, the 手勢 switch or 試戴, and turning any of them on or off does not end voice. The two permissions are separate prompts. (P0)
29. **Voice-started wear.** "Make it fit my wrist" runs the agent's tools under the existing rules. If the camera is off, the tool returns the "turn on the camera" result, the agent's final reply says so, and GPT-Live speaks it. Voice never turns the camera on. (P0)
30. **Stop during a voice run.** Stopping a session while a voice-started run is active cancels that run and drops the pending request; changes already applied stay and can be undone (agent-harness R19), and the panel says so. A typed run is never cancelled by voice. (P0, decision 4)
31. **Leaving the page.** When the page is hidden for good (`pagehide`) or the voice component unmounts, the session is closed and the microphone is released. (P0)

### Errors

32. **Start failures.** Each of these ends in the "off" state with a message that says what to do, in the page language, with the microphone and connection released:
    - no key (`VOICE_NOT_CONFIGURED`): "voice needs an OpenAI key in the server's `.env`";
    - no access (`VOICE_NO_ACCESS`): "this key's project cannot use GPT-Live";
    - limit or busy (`VOICE_LIMIT`, `VOICE_BUSY`): try again in a moment;
    - microphone denied (`NotAllowedError`, `SecurityError`): allow the microphone in the browser and press again;
    - no microphone or no browser support (`NotFoundError`, `NotReadableError`, no `getUserMedia` or `RTCPeerConnection`);
    - no `session.started` within 15 seconds, or any other failure: voice could not start.
    (P0)
33. **Connection lost.** If the data channel closes, or the peer connection stays in `failed` or `disconnected` for 5 seconds, the session ends with the message "the voice connection was lost", the microphone is released, and the transcript stays. There is no auto-reconnect. An agent run that is already going continues; if it finishes after the loss, its result shows in the agent panel only. Because the final usage is unconfirmed after a drop (`gpt-live-sources.md`), the panel does not show a used time in this case. (P0)
34. **Service errors.** An `error` event from the service (a rejected command, matched by `client_event_id`) is shown as a short sentence without the event's text, and does not end the session unless the event says the session is closed. [S] The exact event shape is rechecked by the implementation task. (P0)

### Cost

35. **Idle auto-stop.** When neither side has produced transcript for 120 seconds and no agent run or pending request exists, the session stops by itself and the panel says it stopped because nothing was said. (P0)
36. **Session cap.** A session ends after 10 minutes in total, with a message, whatever is happening. The panel warns 1 minute before. At the active rate that caps one session at about $0.50. (P0)
37. **Service-side idle timeout.** The session request asks for `idle_timeout_s` of 30 so that the service moves an idle session to the cheaper standby rate. [S] The field's place and what happens at the timeout (pause or close) are rechecked by the implementation task; if it closes the session, the client handles `session.closed` like a stop. (P1)
38. **The price is stated and kept in one place.** The per-minute prices ($0.05 active, $0.02 standby, 15 seconds billed at creation) are constants in `shared/voice.ts`. The notice (requirement 20), the README and the tests use them; no string hard-codes a price. (P0)
39. **Never automatic.** Nothing starts a session except the user's press: not a page load, a reload, a language switch, a hand gesture or an agent tool. (P0)

### Language

40. **The demo is in English.** With the UI in English, the voice model is told to speak English; the demo sentence and the later commands are English. (P0)
41. **Traditional Chinese is measured, not promised.** Chinese is not in GPT-Live's voice table and no page says it recognises Traditional Chinese (`gpt-live-sources.md`). Voice is available in the zh-TW UI, but its notice and README line say that Chinese is experimental. The real check (requirement 44) contains a zh-TW scenario that records whether the part names and numbers are recognised; its result is written to `design.md` §14 and the README by the reviewer. Until then, no document claims Chinese support. (P1, decision 8)

### Tests

42. **The default suite never calls OpenAI.** Unit tests inject a fake `fetch` for the server route and a fake transport for the browser logic; e2e tests use a fake WebRTC peer and data channel. No test needs `OPENAI_API_KEY`; with the key variable unset, `npm run check` and the whole e2e suite pass. (P0)
43. **E2E with a fake peer.** An init script replaces `RTCPeerConnection` with a scripted peer whose data channel the test drives (it emits `session.started`, transcript deltas, `session.delegation.created`, and records what the page sends). `/api/voice/*` and `/api/agent` are intercepted with `page.route`. The Chromium fake microphone (already enabled in `playwright.config.ts`) serves the audio request. (P0)
44. **One opt-in real check.** `npm run verify:voice` (and the Playwright file it starts, `tests/e2e/live-voice.spec.ts`, gated by `RUN_LIVE_VOICE=1` like `live-cli.spec.ts`) opens a real GPT-Live session from real Chromium, plays a generated speech sample as the fake microphone, and stubs `/api/agent` with a scripted stream so that only GPT-Live is billed. Scenarios: (A, P0) the English demo sentence and a follow-up command; (B, P1) a Traditional Chinese sentence with part names and numbers; (C, P1) a stubbed run that lasts longer than the 30-second idle timeout, to see whether a late commentary still gets spoken. It writes a JSON report to `artifacts/local/` with the event types seen, the transcripts, whether and when `session.delegation.created` arrived, the delay from the end of speech to delegation, the used seconds, and the estimated cost. The report contains no key and no audio. (P0 for A)
45. **The user approves every real run.** No Kiro session runs `verify:voice` or sets `RUN_LIVE_VOICE`. The script prints the estimated cost and does nothing unless it is called with `--confirm`. The user runs it, and the reviewer records the result. Estimated cost: about $0.10 for scenario A, about $0.25 for all three (estimates from the per-minute prices; the real figure comes from `usage.seconds`). (P0)
46. **No new npm dependency.** The route uses `fetch`; the browser uses the platform WebRTC API; the real check uses the Playwright already installed. (P0)

### Strings

47. **Every new user-facing string** goes into a `defineText` table with zh-TW and English: `src/voice/text.ts` (panel, notice, states, errors) and `server/i18n/voice.ts` (route errors). Text that only the voice model reads (the instruction text and the commentary wrappers) is English, is not user-facing, and lives in `server/voice-instructions.ts` and `src/voice/commentary.ts`. The stray-string scan (`tests/unit/i18n-scan.test.ts`) must stay green. (P0)

## Non-functional requirements

48. **Security.** The server stays on `127.0.0.1`, keeps the origin check, `no-store` and `nosniff`, and never logs keys, SDP, transcripts or upstream bodies. The new routes validate input with Zod (`strictObject`), and the browser validates every inbound event with a Zod schema before using it; unknown event types are ignored. Transcripts are untrusted text: they are rendered as text and reach the agent only as the instruction string, the same as typing. A unit test checks that `src/` never contains the key name, the upstream host or an `Authorization` header.
49. **Privacy.** The audio goes to OpenAI only while a session is live. The camera image stays in the browser. The README and `product.md`'s privacy line gain one sentence about the microphone (the reviewer edits the steering file; this spec does not).
50. **Release on every path.** After a stop, an auto-stop, a failure, a lost connection, `pagehide` or unmount, within 1 second the microphone tracks are stopped, the data channel and peer connection are closed, and all timers are cleared. This is a unit-tested invariant of the controller, with one test per path.
51. **Performance.** With voice off, the feature costs one idle button and no timer or listener. With voice on, transcript deltas are batched so React renders at most once per 100 ms, because the 2-core laptop also runs hand tracking. The extra CPU of WebRTC next to MediaPipe is not measured yet; the manual check in task 3 records the hand rate with voice off and on, and reports it without a promise.
52. **Accessibility.** The controls are real buttons with names; the state text is a live region; the notice is reachable and closable by keyboard.
53. **README.** One section: what voice needs (a key whose project has GPT-Live access), what it costs, what is sent to OpenAI, how to try it, the English-only claim, and that a headset avoids echo. The project must still install and run from the README alone; voice is optional.
54. **Quality gate.** Every task has Vitest unit tests; `npm run check` passes before a task is marked done and the real result is reported.
55. **Language of documents.** This spec, the design, the tasks, the README and commit messages are English.

## Dependencies on other specs

| Spec | What voice needs from it |
|---|---|
| `agent-harness` (done) | The run, `/api/agent`, SSE, one run at a time, cancel, the rule that `wear_on_arm` never starts the camera. |
| `english-ui` (T3–T6 open) | `defineText`, `useLang`, `apiHeaders`. The language switch stays hidden until english-ui Task 6 turns English on (`ENGLISH_UI_READY`); the demo needs that to show an English page. Voice itself works in either language. |
| `workbench-ui` (T3–T7 open) | Task 3 will move panels into docks and make the agent panel a bar. The voice panel is one self-contained component with props only, so moving it later is a placement change. Whoever lands second adapts. |
| `agent-platform` (open) | Independent. Its R37 asks every new route to reject a foreign `Host` header; when it lands, `/api/voice/*` joins that list. The live channel and MCP are not used by voice. |
| `body-fit` (T5–T7 open) | The "make it fit my wrist" command uses its tools through the agent; nothing in voice depends on its tasks. |

## Priorities and build order

- **P0:** requirements 1–17, 19–24, 26–36, 38–40, 42–43, 44 (scenario A), 45–48, 50, 52–55.
- **P1:** requirements 18, 25, 37, 41, 44 (scenarios B and C), 49 (steering sentence), 51 (batching and the manual measurement).
- **P2:** none. Every requirement above is planned; only the user decides cuts.

Build order: **Task 1 → Task 2 → Task 3** (`tasks.md`). Task 1 is server only, Task 2 is browser logic with no React, Task 3 is the hook, the panel, the e2e specs, the opt-in check and the README.

## Decisions

Each decision lists the options and the recommendation; `design.md` and `tasks.md` follow the recommendations until the user says otherwise.

1. **Delegation mode.** (a) Client delegation: the browser runs the existing agent and sends back commentary; (b) Responses delegation: GPT-Live calls a Responses model with functions we define. **Recommendation: (a).** The project state lives in the browser (agent-harness R1), the harness already validates tools, and it runs on any back end (Codex, Claude, OpenAI). (b) would need a second tool layer at OpenAI, would send project data there, bills the backend model on top of the voice minutes, and would not use the user's Codex or Claude login.
2. **How the end of a request is detected.** (a) `session.delegation.created` plus 600 ms of transcript quiet (requirement 12); (b) quiet time alone (for example 1.5 s after the last delta); (c) (a) in the first version, with (b) added only if the real check shows delegation does not fire. **Recommendation: (a), with the trigger kept in one pure module so (b) can be added in an hour.** (b) alone would also fire on a pause in the user's sentence and on chat the model should answer itself. (a) depends on GPT-Live choosing to delegate, which is exactly what the real check (scenario A) measures. If it fails, the user decides whether to switch to (b); a Kiro session does not switch on its own.
3. **A request arrives while the agent is busy.** (a) Tell GPT-Live to say "still working" and drop the request; (b) hold one pending request and run it when free (newer replaces older); (c) cancel the running run and start the new one. **Recommendation: (b).** The demo's commands come quickly ("explode it", then "join these parts"), and a dropped command would look like a bug. (c) throws away work that has been paid for. (a) is simpler but makes the user repeat.
4. **Stop while a voice-started run is active.** (a) Cancel the run; (b) let it finish silently. **Recommendation: (a).** After stop the result cannot be spoken, and changes that appear later with no voice would surprise the user. Applied changes stay and are undoable.
5. **Which key.** (a) Reuse `OPENAI_API_KEY`; (b) a separate `VOICE_API_KEY`. **Recommendation: (a).** One key to set; `.env.example` already has the name. The cost of (a) is that a key with no GPT-Live access shows `VOICE_NO_ACCESS`, which the panel explains.
6. **Cost limits.** Client idle auto-stop 120 s, session cap 10 min, service idle timeout 30 s. **Recommendation: these values.** A forgotten session costs at most about $0.06 after the last word (30 s at the active rate, then standby until 120 s) and at most about $0.50 in total. A shorter idle stop would cut off a user who is waiting for a long agent run; a run in progress already counts as activity.
7. **How often the notice shows.** (a) Once per browser, remembered; (b) before every session. **Recommendation: (a).** The microphone permission prompt appears in the browser each time anyway, and the panel keeps a one-line "sent to OpenAI" reminder visible while live.
8. **Chinese.** (a) Voice available in zh-TW, labelled experimental until measured; (b) voice only in English; (c) hide the button in zh-TW. **Recommendation: (a).** The user may demo in either language and the real check will say how well Chinese works; (b) and (c) remove the chance to find out. The README claims English only.
9. **New dependency for the real check.** (a) None: Playwright's Chromium plays the sample as a fake microphone and makes the WebRTC call; (b) a Node WebRTC package so the check runs without a browser. **Recommendation: (a).** (b) adds a native or large dependency for one opt-in script. If (a)'s fake-audio flag does not behave as expected on this laptop, the task stops and asks, and (b) is the user's call.
10. **Opt-in check and the steering rule.** `hackathon.md` says only `verify:real` and `verify:edit` may call a real back end, and `tech.md` lists those two scripts. **Recommendation: add `npm run verify:voice` as the third, and the reviewer updates the two steering lines and the hook README after the user agrees.** This spec does not edit steering files. The `guard-rules` hook already blocks `verify:*` for Kiro sessions.
11. **Where the panel sits.** (a) Next to the agent panel in today's control column, and workbench-ui Task 3 moves it later; (b) wait for workbench-ui Task 3's HUD. **Recommendation: (a).** Voice is needed for the demo and workbench-ui is not finished; the component takes props only, so the move is small.
12. **Sample audio for the real check.** (a) Generated on the user's machine by the Windows speech engine (`System.Speech`, built in) into the git-ignored `artifacts/local/`; (b) a recording the user makes. **Recommendation: (a),** with (b) as the fallback if the machine has no English voice or no zh-TW voice. A synthetic voice is a fair test of recognition but not of a real accent; the demo rehearsal covers that by hand.
13. **A spoken greeting at start.** (a) None; (b) a short greeting through a `developer` message in `input`. **Recommendation: (a).** A greeting bills speech time before the user has said anything.
14. **Schedule.** The deadline is 2026-12-04 14:00 PT. This spec has three tasks. **No cut is recommended.** If Task 3 runs out of credit, it stays `[~]` and the report says what is missing; the user decides what to drop.

## Decisions from review (2026-11-30)

Decided by the user after the spec session's report (Kiro, Claude Sonnet 5.5, 16.8 credits) and the reviewer's review; this section wins over the text above, over `design.md` and over `tasks.md`.

15. **Decisions 1, 3–9, 12, 13 and 14 follow the recommendations.**
16. **Decision 2: (a), confirmed by a real probe before any task started.** The reviewer wrote a throwaway page and Node route (scratch folder, not in the repository, not committed) and the user spoke into four real `gpt-live-1.1` sessions with client delegation (223 billed seconds, about $0.19). Results, recorded in `gpt-live-sources.md` "Probe results": `session.delegation.created` arrives 0.6–0.75 s after the last input transcript delta for design requests ("make a wristband …", "now explode it"); small talk is not delegated; the model acknowledges at once ("Sure — putting that wristband together now.") and then waits; a `session.commentary.append` of `{ type, delegation_id, content }` is acknowledged by `session.commentary.appended` and spoken as a paraphrase. **`client_event_id` is rejected** on `session.commentary.append` (`unknown_parameter`), and `session.commentary.appended` carries no `client_event_id`; outbound events therefore carry no `client_event_id`, acknowledgements are matched by order, and an `error` event is shown without matching it to a command (R34, design §4 "Events" are amended accordingly). The 600 ms quiet rule of R12 stays as the starting value.
17. **Decision 10: (a).** `npm run verify:voice` is the third script allowed to call a real back end, only when the user runs it. The reviewer updated `.kiro/steering/hackathon.md`, `.kiro/steering/tech.md` and `.kiro/hooks/README.md`, and extended the `guard-rules` hook: it now denies `verify:voice` and any command that sets `RUN_LIVE_VOICE` (the spec's claim that the hook already blocked every `verify:*` was wrong; it blocked only `verify:real` and `verify:edit`). Tests in `tests/unit/guard-rules.test.ts`.
18. **Decision 11: (b), changed by the user.** workbench-ui Task 3 (the full-screen workbench) runs before voice Task 3 in the demo plan, so the voice panel goes straight into that layout; it is placed after the agent panel only if workbench-ui Task 3 has not landed when voice Task 3 starts.
19. **The panel shows the microphone in use.** In the probe, Chrome's default input was a virtual "Steam Streaming Microphone" that delivers silence; the session billed with no transcript at all. While live, the voice panel shows the input device's label (`MediaStreamTrack.label`), and if no input transcript arrives within 20 s of `session.started`, it shows a hint to check the microphone choice in the browser. Strings in `src/voice/text.ts` (voice Task 3).
20. **Demo wording.** With the user's accent, "smart bracelet" was heard as "small box" and "haptic motor" as "hot-plate motor"; "wristband", "circuit board", "vibration motor" and "vibration module" were heard correctly. The demo sentence becomes "Make a wristband with a battery, a circuit board and a vibration module." (tests may keep the original sentence; it is only an example).

## Decisions from review of Task 1 (2026-12-03)

Recorded by the reviewer after the Task 1 session's report (Kiro, Claude Haiku 5.5, 1.98 credits), the diff and the checks; this section wins over the text above, over `design.md` and over `tasks.md`.

21. **[S] item rechecked by the session: `session.idle_timeout_s`.** The WebRTC page does not mention it; the conversations page (`live-conversations`, "Configure standby") does: an integer of 5–60 seconds set when the WebRTC session is created; without it the session does not go to standby. After the timeout the service pauses inference (standby) and keeps the connection open; it does not close the session. The server sends `idle_timeout_s: 30`. For Task 2: a standby is not a `session.closed`. The upstream body is `{ session: { model, instructions, delegation: { type }, store, idle_timeout_s }, transport: { type, sdp } }`; no `audio`, no `client_event_id`, no `acknowledgement_delay_ms`.
22. **Deviations, accepted.** (a) `createVoiceService` takes an optional `timeoutMs` (default `UPSTREAM_TIMEOUT_MS`) so the 504 test runs in milliseconds; `AppOptions.voice` does not expose it. (b) The zh-TW "not configured" sentence names no environment variable (no technical terms in errors, R9); README (Task 3) must say how to set the key. (c) Malformed JSON still gets the app's existing `INVALID_JSON` (400), not `INVALID_REQUEST`.
23. **Not verified:** no real OpenAI call. The 201 shape matches the probe of 2026-11-30; the mapping of 401 / 403 / 404 / 429 follows the docs, and which status a project without GPT-Live access really gets is left to the real check.
24. **Checks.** `npm run check` passed (2436 passed, 1 skipped; 57 new tests). The reviewer's full e2e run was **stopped at the user's request** (laptop on battery) after about 76 of 146 cases, none failed; the full suite is rerun in the review of Task 2. Task 1 changes no UI file.

## Decisions from review of Task 2 (2026-12-03)

Recorded by the reviewer after the Task 2 session's report (Kiro, Claude Haiku 5.5, 13.11 credits), the diff and the checks; this section wins over the text above, over `design.md` and over `tasks.md`.

25. **Deviations from the task text, accepted.** (a) `VoiceSession` takes a `createTransport` factory, because every start needs a new peer connection. (b) `runAgent(text, signal)` takes an `AbortSignal`, so stopping voice cancels the run voice started (R30). (c) Two delegations that arrive before a request closes are merged into one run, and both ids get the result. (d) The state has three flags (`speaking`, `working`, `waiting`) instead of one activity field; mute shows first. (e) The notice agreement lives in the UI layer, not as a controller phase. (f) Timers are injected (the repo had no fake-timer example). (g) On `session.closed`, `expired` shows the cap message, `connection_lost` the lost-connection message, `content` and `remote_hangup` the service error (design had no rule; the reasons come from the conversations page). (h) `elapsedTickMs` 1,000 ms only refreshes the elapsed time; no design §3 constant changed.
26. **[S] items rechecked by the session on the conversations page.** `session.closed` carries `usage.seconds` and `reason` (`close_requested`, `expired`, `content`, `remote_hangup`, `connection_lost`) and also arrives after a dropped connection; `error` carries `client_event_id` inside the error object in the page's example (only `error.code` is read, nothing is matched); `delta` is appended as sent, `start_ms`/`end_ms` count from the session start as `[start, end)`; `session.paused`/`resumed` are ignored (item 21). `offset_ms` is not on that page (known from the probe only). Where the page says acknowledgements are matched by `client_event_id`, the probe and item 16 win: outbound events carry none and acknowledgements are matched by order.
27. **For Task 3.** `createTransport` must read the current language at each start (`notifyLanguage` only updates the controller); the microphone label of item 19 is not exposed yet. The voice panel goes in the right dock, opened by a 語音 toggle in the HUD and kept open by the focus edge while voice is live (user decision, 2026-12-03, because the left dock is hidden in focus mode, which turns on with hand control).
28. **Reviewer edit request carried by this task:** `tests/e2e/visual-backgrounds.spec.ts` now waits for `data-focus="true"` before `openPanel('生成與修改')`, fixing the test-only race of body-fit decision 45 (workbench-ui Task 3a); the session ran the spec 9 of 9.
29. **Checks.** `npm run check` passed (2564 passed, 1 skipped; 128 new tests). Full e2e suite in the reviewer's run: 145 passed, 1 failed (32.0 min, `PLAYWRIGHT_GPU=1`); the failure was the load-sensitive body-fit case "a second hand that pinches near the object…" (body-fit decision 30), which passed 2 of 2 when rerun alone. This run also covers Task 1, whose own full run was stopped (item 24). No real WebRTC or OpenAI call was made.

## Decisions from review of Task 3 (2026-12-04)

Recorded by the reviewer after the Task 3 session's report (Kiro, Claude Haiku 5.5, 41.86 credits), the diff and the checks; this section wins over the text above, over `design.md` and over `tasks.md`.

30. **Placement, as decided on 2026-12-03 (item 27).** `voice` is a right-dock panel right after `export` in `DOCK_ORDER`, opened by a 語音 / Voice toggle in the HUD placed after 生成與修改, kept mounted while closed (`keepMounted`), so closing the panel never stops a live session. `PanelContext.voiceLive` (connecting or live) keeps the panel open through the focus edge; no edge opens it. Strings live in `src/i18n/voice-text.ts` (not `src/voice/text.ts`) because the strict stray-string scan allows Chinese only under the i18n folders.
31. **Deviations, accepted.** (a) Two existing lines of `tests/unit/workbench-panels.test.ts` changed: the `DOCK_ORDER` expectation now includes `voice`, and the `context()` helper sets `voiceLive: false`; both follow from the placement and change no behaviour under test. (b) `useAgentRun.run` returns `AgentRunOutcome` (`busy` when a run is active, `error` with an empty message for empty text, `cancelled` after an abort, otherwise `done` with the final reply); existing callers ignore it. (c) The real-check launcher starts its own server and points Playwright at it with `PLAYWRIGHT_BASE_URL` instead of editing `playwright.config.ts`, which blanks `OPENAI_API_KEY`. (d) While a request waits behind a running one, the status line shows the working state with "waiting for the agent" after it. (e) Item 19 is built: the transport exposes the microphone's `MediaStreamTrack.label` through an optional `micLabel()`, and a hint shows when no input transcript arrives within 20 s of `session.started` (`micHintMs`, shortened in e2e through `?voice-timings=`, which is read only outside Vite's production mode).
32. **Known cosmetic issue, left as is.** In the narrow dock the notice's decline button wraps onto two lines. To revisit with the english-ui and real-device passes.
33. **The workbench-layout failure in the session was load, not voice.** The case "screenshots: the demo in focus mode… and the mascot in its pop pose" must finish a full-page screenshot inside the 900 ms pop before its last assertion; it failed twice in the session (Kiro's other work loading the 2-core laptop) and passed in the reviewer's full run. Treat it like body-fit decision 30 (load-sensitive; rerun alone). Task 3 is marked done.
34. **Not verified.** No real WebRTC, microphone or OpenAI call. `npm run verify:voice` (even without `--confirm`) is blocked for Kiro by the `guard-rules` hook, as intended; the launcher's warning path, `scripts/make-voice-sample.ps1`, the fake-audio flag, the delegation behaviour of GPT-Live and the hand-tracking rate during a real session are left to the user's opt-in real check and the real-device pass. One fake-peer case stopped at "connecting" once in the session and passed on every rerun and in the full run.
35. **Checks.** `npm run check` passed (101 files; 2,593 passed, 1 skipped). Full e2e suite in the reviewer's run: **165 passed, 0 failed** (41.5 min, `PLAYWRIGHT_GPU=1`), including the 19 new `voice.spec.ts` cases. Main chunk 1,084.03 kB → 1,113.84 kB (gzip 320.06 → 329.81 kB).
