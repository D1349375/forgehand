# Voice: talking to the workbench with GPT-Live — Tasks

Implementation order is **1 → 2 → 3**. Task 1 is the server route and nothing else; it changes no UI file and can run beside other specs' tasks. Task 2 is the browser logic with no React and no UI: pure modules, the session controller and the WebRTC transport, all tested in Node with fakes. Task 3 is the hook, the voice panel, the fake-peer e2e specs, the opt-in real check and the README; it is the largest task and the only one that edits `src/App.tsx`. Requirement numbers refer to `requirements.md` (stable ids); section numbers (§) refer to `design.md`. Each task is meant for one fresh Kiro session that starts without memory, so each one lists what to read first and repeats the session facts.

The tasks follow the recommendations of the open decisions in `requirements.md` ("Decisions"). If the user decides otherwise, the reviewer updates the affected task before it starts.

Status legend: `[ ]` not started · `[~]` in progress · `[x]` done.

## Implementation Plan (Kiro task list)

Kiro's native checklist, so the IDE shows **Start task** on each task. Each item points to its full section below: do everything that section says (Read first, Build, Tests, Done when, Session facts). The reviewer keeps the status lines under the `## Task N` headings in step with this list.

Rules for every item, whichever way it is started:
- Do not commit. Mark the item done only when everything under its "Done when" passes; otherwise leave it in progress and report what is missing.
- New user-facing strings go into the `defineText` tables with both Traditional Chinese and English; the strict stray-string scan in `npm run check` fails on new literals elsewhere.
- While working, run only the test files you touch (`npx vitest run <file>`). Run `npm run check` and the task's named e2e specs once the code is done, not after every edit; the reviewer reruns the full checks.
- Never call OpenAI. Never run `npm run verify:voice`, `verify:real` or `verify:edit`, and never set `RUN_LIVE_VOICE`. Tests use fakes only.
- Write comments without backslash escapes such as `\t`, `\f` or `\b` (they turn into control characters).
- Write the final report in Traditional Chinese, in plain words.

- [x] 1. Server: the voice session route, status route and configuration
  - Full instructions: the "Task 1" section below.
- [x] 2. Browser logic: transcript, request detection, commentary, session controller and WebRTC transport
  - Full instructions: the "Task 2" section below.
- [x] 3. The voice panel, the e2e specs with a fake peer, the opt-in real check and the README
  - Full instructions: the "Task 3" section below.

## Parallel sessions and file ownership

Other Kiro sessions work in this same working tree at the same time (`english-ui`, `workbench-ui`, `body-fit`, `design-fidelity` and `agent-platform` have open tasks). Their uncommitted changes are expected and are not yours.

| This spec creates (only these sessions edit them) | Shared files this spec edits (other specs edit them too) |
|---|---|
| `shared/voice.ts`, `shared/voice-events.ts`, `server/voice.ts`, `server/voice-instructions.ts`, `server/i18n/voice.ts`, `src/voice/**`, `scripts/verify-real-voice.ts`, `scripts/make-voice-sample.ps1`, `tests/unit/voice-*.test.ts`, `tests/e2e/fake-live.ts`, `tests/e2e/voice.spec.ts`, `tests/e2e/live-voice.spec.ts`, `.kiro/specs/voice/**` | `server/app.ts`, `server/index.ts`, `.env.example`, `src/App.tsx`, `src/styles.css`, `src/agent/useAgentRun.ts`, `README.md`, `package.json` |

Not edited by this spec (the reviewer does it after the user agrees, decision 10): `.kiro/steering/*`, `.kiro/hooks/*`, `docs/PRIOR_WORK.md`.

**Rules for every task** (repeated in each task's session facts):
- Create and edit only the files the task lists under **Build** and **Tests**. Never revert, reformat, stage or "fix" a file you did not change, and never run `git checkout`, `git restore`, `git stash`, `git reset` or `git clean`.
- Before the first edit of a shared file (right column above), run `git status --short <file>`. If it shows changes, another session is still working on it: stop and ask. Do not wait in a loop.
- Never read, write or print `.env`; use `.env.example` for documentation. The key never appears in code, tests, logs, reports or screenshots.
- If `npm run check` fails only in files you did not touch, report the files and the error and do not fix them; the task is then not done until the reviewer confirms.
- Only one session runs Playwright at a time, because the suite needs ports 5197/8797. If they are taken, another session is running e2e: wait a few minutes and try again, at most three times, then report. Never stop a process you did not start.

---

## Task 1 — Server: the voice session route, status route and configuration

`[x]`

The server can turn a browser's SDP offer into a GPT-Live session without the key ever leaving the server, and can say whether voice is configured. Nothing else changes: no UI, no browser code, and every existing test passes without edits.

**Read first:** `.kiro/specs/voice/gpt-live-sources.md` (all of it: "Connecting from a browser", "Model and price"); `requirements.md` R2–R9, R17, R37, R47, R48, decisions 5, 6, 10; `design.md` §3, §4 (server route and the upstream request), §9, §10; `server/app.ts` (the origin middleware, `AppOptions`, `modelRoute`, the `/api/agent` route, `requestLang`, the error handler); `server/provider.ts` lines 124–171 (how a key and an injectable `fetcher` are handled, and `GenerationError`); `server/index.ts` (how options reach `createApp`); `server/i18n/pull-out.ts` and `shared/i18n/define.ts` (the `defineText` table pattern); `.env.example`; one existing supertest file for `createApp` (`Get-ChildItem tests\unit` and pick the one that builds the app with a fake provider). Recheck the **[S]** items you depend on (`idle_timeout_s`, where `acknowledgement_delay_ms` goes) against the official pages named in `gpt-live-sources.md` (reading is allowed; calling the API is not). Do not browse for anything else.

**Build:**
- `shared/voice.ts`: the constants of design §3 that the server and tests use, the request, response and status schemas (`strictObject`, SDP rule of R4), the error code list, `estimateCost`. Constants for the browser's timings may be added now so Task 2 imports them; keep them in the table's names.
- `server/voice-instructions.ts`: `voiceInstructions(lang)`, English text that covers every point of R17 and the language line of design §10. Keep it under 16,384 tokens (a few hundred words is enough).
- `server/i18n/voice.ts`: `VOICE_ERRORS` as a `defineText` table, one sentence per code of R9 in zh-TW and English, no technical terms and no echo of any input.
- `server/voice.ts`: `createVoiceService` (design §2): `status()`, `createSession(sdp, lang, signal)`, the upstream call with a 15-second limit and the caller's abort signal, the status mapping of R9, validation of the upstream answer, and the cost guard of R8 (one in flight, six per minute, with an injectable clock). Errors carry a code and a status only; the upstream body, the key and the SDP are never stored in an error, a log or a message.
- `server/app.ts`: `AppOptions.voice`, and the two routes `GET /api/voice/status` and `POST /api/voice/session` using `requestLang(res)`. No change to existing routes, the body-size parsers or the concurrency counter.
- `server/index.ts`: read `OPENAI_API_KEY` and `VOICE_MODEL` from the environment and pass them as `voice`, whatever `MODEL_PROVIDER` is. Do not log the key or whether it is set beyond what the start-up line already says; do not add a line about voice that includes any value.
- `.env.example`: one short block in English for voice: the key is shared with the `openai` provider and is required for voice, the project needs GPT-Live access, voice is billed per minute, and `VOICE_MODEL` is optional. Do not rewrite existing lines.

**Tests:**
- New `tests/unit/voice-shared.test.ts` and `tests/unit/voice-server.test.ts`: design §11 rows with those names. Use a fake `fetcher` and `supertest`; assert on the upstream call (URL, `Authorization`, JSON body fields `model`, `delegation`, `store`, `transport.sdp`, non-empty `instructions`), on every status mapping, and that neither the key, the SDP nor the upstream error text appears in any response body or header or in `console` output (spy on the console methods).
- No existing test may be edited. If one fails, stop and report.
- `npm run check`.
- E2E: run `tests/e2e/agent-panel.spec.ts` once at the end, to show `/api/agent` and the app startup are unchanged. The full suite is the reviewer's.

**Dependencies:** none (`agent-harness` is done).

**Done when:** `npm run check` passes; the new unit tests are green with `OPENAI_API_KEY` unset; `tests/e2e/agent-panel.spec.ts` passes; and the report lists (a) which of the **[S]** items you rechecked and what you found, with the page you read, (b) the exact `session` object the server sends (field names only, no values of the key or SDP), (c) how to try it without spending money: the unit tests only.

**Session facts:**
- Other Kiro sessions work in this working tree at the same time (see "Parallel sessions and file ownership"). Their uncommitted changes are expected. Edit only the files listed above; never revert, reformat or stage anything else; never run `git checkout`, `git restore`, `git stash`, `git reset` or `git clean`. `server/app.ts`, `server/index.ts` and `.env.example` are shared: check `git status --short` for each before its first edit and stop and ask if it shows changes.
- Never call OpenAI and never run the dev server. Tests use a fake `fetcher`. Never read `.env`.
- If `npm run check` fails only in files you did not touch, report the files and the error and do not fix them.
- E2E: in PowerShell, first set `$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = "$env:LOCALAPPDATA\ms-playwright\chromium_headless_shell-1243\chrome-headless-shell-win64\chrome-headless-shell.exe"` and `$env:PLAYWRIGHT_GPU = "1"`. Never download browsers or MediaPipe models.
- The e2e suite starts its own server on ports 5197/8797 and fails if they are taken. Only one session runs Playwright at a time: if the ports are taken, wait a few minutes and try again, at most three times, then report. Never stop a process you did not start.
- `npm run check` (type check + build + unit tests) must pass before the task is marked `[x]`; report the real result.
- Do not add dependencies. If a test is flaky, or a failure cannot be fixed within two or three attempts, stop and report. Never drop or simplify a requirement on your own; only the user decides cuts.
- Do not commit; the reviewer commits (suggested message: `feat(voice): add the GPT-Live session route and status (spec voice, task 1)`).
- User-facing strings are in the `defineText` tables with zh-TW and English; code, comments and reports are English (the report itself is Traditional Chinese).

**Requirements:** 2–9, 17, 37 (request field), 38 (constants), 42, 46, 47 (server table), 48.

---

## Task 2 — Browser logic: transcript, request detection, commentary, session controller and WebRTC transport

`[x]`

All voice behaviour exists as tested modules with no React: merging transcripts, closing a request, building commentary, running a session (start, delegate, hold, stop, mute, idle, cap, lost connection), and the WebRTC transport that does the real browser calls through injected dependencies. Nothing is visible in the app yet, and no existing file changes.

**Read first:** `.kiro/specs/voice/gpt-live-sources.md` (all of it: "Connecting from a browser", "Delegation", "Transcripts and session control"); `requirements.md` R1, R10–R16, R18, R21, R23–R25, R28, R30–R36, R41, R47, R50, R51, decisions 2, 3, 4, 6; `design.md` §3 to §6, §8, §9, §11 (the unit rows); `shared/voice.ts` (from Task 1); `src/agent/events.ts` and `src/agent/stream.ts` (how the app validates inbound data with Zod and ignores unknown events); `src/i18n/api.ts` (`apiHeaders`) and `src/i18n/lang-store.ts` (the storage pattern for the notice flag); `tests/unit/` (one existing test that uses a fake clock, to match its style); `src/agent/request.ts` (`errorMessageFromBody`). Recheck the **[S]** event items you use (`error`, `session.closed`, `usage`) and the meaning of `delta`, `start_ms`, `end_ms`, `offset_ms` against the official pages named in `gpt-live-sources.md` (reading only).

**Build** (pure modules first, then the controller, then the transport):
- `shared/voice-events.ts`: inbound schemas and `parseLiveEvent` (unknown or malformed input gives `null`, never throws), outbound builders **without** `client_event_id` (the service rejects it on `session.commentary.append`; requirements, decisions from review, item 16).
- `src/voice/transcript.ts`, `src/voice/request-detector.ts`, `src/voice/commentary.ts` (design §2, §6). The commentary wrappers are English model-facing text, not user-facing; keep them in `commentary.ts`.
- `src/voice/transport.ts`: the `VoiceTransport` interface and the typed errors (design §4).
- `src/voice/state.ts`: the reducer and the derived display state (design §4, R22).
- `src/voice/session.ts`: the controller (design §5, §6): `start`, `stop(reason)`, `mute`, `notifyLanguage`, `onAgentIdle`, the pending request, the idle, cap, warning and elapsed timers, the lost-connection grace time. It takes the transport, a `runAgent(text) => Promise<AgentRunOutcome>` function, a clock and optional timing overrides. It never logs.
- `src/voice/webrtc-transport.ts`: the flow of design §5 steps 3 to 9, with `deps` for `getUserMedia`, `RTCPeerConnection`, `fetch` and the audio sink. It owns the ICE wait with its cap and the release of tracks on every path.
- `src/voice/notice-store.ts`: read and write the agreement flag; works with blocked storage.
- The `AgentRunOutcome` type lives in `src/voice/transport.ts` for now; Task 3 makes `useAgentRun` return it.

**Tests:**
- New `tests/unit/voice-transcript.test.ts`, `voice-request-detector.test.ts`, `voice-commentary.test.ts`, `voice-controller.test.ts`, `voice-transport.test.ts`: design §11 rows with those names, including one release test per path of R50 and the held and replaced request cases of R16. Use fake timers or an injected clock; no real timers longer than a few milliseconds.
- Add a case for the demo sentence "a smart bracelet with a battery, a PCB and a haptic motor" through the detector and the controller, and for a Traditional Chinese sentence through the transcript joiner (no spaces added).
- `npm run check`.
- E2E: nothing new runs yet. Run `tests/e2e/workbench.spec.ts` once at the end, to show the build and startup are unchanged. The full suite is the reviewer's.

**Dependencies:** Task 1 (`shared/voice.ts`).

**Done when:** `npm run check` passes; the new unit tests are green with no network and no key; `tests/e2e/workbench.spec.ts` passes; no file outside the Build list changed; and the report lists (a) the **[S]** items you rechecked and what you found, (b) any assumption in design §4 that the docs contradicted (and what you did), (c) the constants you changed from design §3, if any, with the reason.

**Session facts:**
- Other Kiro sessions work in this working tree at the same time (see "Parallel sessions and file ownership"). Their uncommitted changes are expected. Edit only the files listed above; never revert, reformat or stage anything else; never run `git checkout`, `git restore`, `git stash`, `git reset` or `git clean`. This task creates new files only; it edits no shared file.
- Unit tests run in Node without jsdom. Keep every browser API behind an injected argument. Never call OpenAI, never use a real timer for the idle or cap tests.
- If `npm run check` fails only in files you did not touch, report the files and the error and do not fix them.
- E2E: in PowerShell, first set `$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = "$env:LOCALAPPDATA\ms-playwright\chromium_headless_shell-1243\chrome-headless-shell-win64\chrome-headless-shell.exe"` and `$env:PLAYWRIGHT_GPU = "1"`. Never download browsers or MediaPipe models.
- The e2e suite starts its own server on ports 5197/8797 and fails if they are taken. Only one session runs Playwright at a time: if the ports are taken, wait a few minutes and try again, at most three times, then report. Never stop a process you did not start.
- `npm run check` (type check + build + unit tests) must pass before the task is marked `[x]`; report the real result.
- Do not add dependencies. If a test is flaky, or a failure cannot be fixed within two or three attempts, stop and report. Never drop or simplify a requirement on your own; only the user decides cuts.
- Do not commit; the reviewer commits (suggested message: `feat(voice): add the session controller and WebRTC transport (spec voice, task 2)`).
- Strings the user sees are not created in this task (the controller emits codes). Model-facing English text stays in `commentary.ts`. Code, comments and reports are English (the report itself is Traditional Chinese).

**Requirements:** 1, 10–16, 18, 21 (the request order), 23, 24 (events), 25 (used time), 28 (audio-only request), 30–36, 37 (client side), 42, 46, 47 (none), 50, 51 (batching in the reducer or hook input).

---

## Task 3 — The voice panel, the e2e specs with a fake peer, the opt-in real check and the README

`[x]` (reviewed 2026-12-04; see requirements.md "Decisions from review of Task 3")

The user can press a voice button in the workbench, accept the notice, speak, and see and hear the agent work, with every error, stop and cost rule in place. A fake-peer e2e suite proves it without OpenAI. The opt-in real check exists, but is **not run** by the session. The README explains voice.

**Read first:** `requirements.md` R14, R19–R29, R31–R34, R38–R41, R43–R45, R47, R49–R53, decisions 7, 8, 9, 11, 12; `design.md` §7, §8, §10, §11 (the e2e and real-check parts), §13; `src/voice/**` and `shared/voice*.ts` (Tasks 1 and 2); `src/agent/useAgentRun.ts` (the `run` function and its refs), `src/agent/AgentPanel.tsx`; `src/App.tsx` (where `useAgentRun`, `useLang`, `disabled` for the agent panel and `pagehide`-style effects are, and the JSX of the control column); `src/styles.css` (the `.panel`, `.notice` and `.agent-*` rules to match); `src/i18n/LanguageProvider.tsx` (`useLang`) and one existing component's `defineText` table; `tests/e2e/agent-panel.spec.ts` (how `/api/agent` is routed with an SSE body), `tests/e2e/fake-hands.ts` or `fake-body.ts` (how a helper installs an init script), `tests/e2e/live-cli.spec.ts` (the `RUN_LIVE_CLI` gate), `playwright.config.ts`; `README.md` (where to put a section; the install and run steps); `package.json` (scripts). Run `git status --short` on `src/App.tsx` and `src/styles.css` before the first edit: they are shared with open specs, and if either shows changes, stop and ask.

**Build** (in this order; stop and report at any point where a requirement cannot be met):
- `src/agent/useAgentRun.ts`: `run` returns `Promise<AgentRunOutcome>`: `done` with the final reply, `error` with the failure message the panel already shows, `cancelled`, or `busy` when a run is active (the early return that exists today). Existing callers ignore the value and must not change behaviour. Add a way for the voice hook to learn that the agent became idle (a callback in the options, or reading `status` in an effect).
- `src/voice/text.ts`: every user-facing string in `defineText`: panel labels, state names, the notice (prices from `shared/voice.ts`), errors, transcript labels, the Chinese-is-experimental line.
- `src/voice/useVoice.ts`: builds the controller and the real transport once; passes `run` from `useAgentRun`, `canRun`, `lang`; reacts to `agent` going idle, to `lang` changes (`notifyLanguage`), and to `pagehide` and unmount (`stop`); batches transcript updates (R51); reads `?voice-timings=` only when `import.meta.env.MODE` is not `production` (design §13, risk 6).
- `src/voice/VoicePanel.tsx`: the elements and test ids of design §7, props only, keyboard reachable, live region, no HTML from transcripts.
- `src/App.tsx`: one `useVoice` call and one `<VoicePanel>` placed in the workbench-ui Task 3 layout (decision 11 as decided: workbench-ui Task 3 lands first; only if it has not landed, after the agent panel); the voice button must not be registered as a hand target (check how `src/hands` finds targets; if any rule would include it, report instead of editing `src/hands`).
- `src/styles.css`: one block of rules for `.voice-*`, matching the existing panel look; honour `prefers-reduced-motion`.
- `tests/e2e/fake-live.ts` and `tests/e2e/voice.spec.ts`: design §11, cases 1 to 11.
- `tests/unit/voice-text.test.ts` and `tests/unit/voice-boundary.test.ts`: design §11.
- `tests/e2e/live-voice.spec.ts`, `scripts/verify-real-voice.ts`, `scripts/make-voice-sample.ps1`, and the `verify:voice` entry in `package.json`: design §11 ("The real check"). The launcher prints the estimate and exits unless `--confirm` is passed; it spawns with `shell: false`; the spec is skipped unless `RUN_LIVE_VOICE=1`; the report goes to `artifacts/local/` and holds no key and no audio. **Write it; do not run it.**
- `README.md`: one section (R53): needs, cost (from the constants), what is sent, how to try it, English-only claim, headset advice, and how the opt-in check is run and that it spends money. Add the privacy sentence of R49 to the README only (not to steering).

**Tests:**
- The new e2e spec and the unit tests above, then these existing specs once the code is done: `tests/e2e/agent-panel.spec.ts` (the agent flow and `useAgentRun`), `tests/e2e/workbench.spec.ts` (the page and camera), `tests/e2e/workspace.spec.ts` (App wiring), `tests/e2e/hand-control.spec.ts` (hands next to voice), `tests/e2e/arm-try-on.spec.ts` (try-on next to voice). If one fails for a reason unrelated to your change, report it and do not fix it.
- `npm run check`, with `OPENAI_API_KEY` unset.
- `npm run build`: report the main chunk size before and after.
- Manual check, to be reported without a promise (R51): with the fake-peer page, hands and camera on, compare the hand rate with the voice panel off and with a (fake) session live. The real hand rate with a real WebRTC session is the user's to measure; say so in the report.

**Dependencies:** Tasks 1 and 2. If `english-ui` or `workbench-ui` Task 3 has landed in `src/App.tsx`, adapt the placement and say so in the report.

**Done when:** `npm run check` passes with no key set; `voice.spec.ts` and the five existing specs above pass; `verify:voice` exists and, run **without** `--confirm`, only prints its warning and exits (you may run it that way to show it); the report gives (a) one screenshot of the panel in the states off, notice, live with a transcript, and an error (from the e2e run), (b) the list of existing files edited with one line each, (c) the chunk sizes, (d) the exact commands the **user** runs for the real check, with the estimated cost and the reminder that the user must approve it, (e) which parts of the real check could not be verified without running it (the fake-audio flag, `%noloop`, the SAPI voice), (f) how to try voice by hand without spending money (`npm run dev`; the panel will report "not configured" without a key).

**Session facts:**
- Other Kiro sessions work in this working tree at the same time (see "Parallel sessions and file ownership"). Their uncommitted changes are expected. Edit only the files listed above; never revert, reformat or stage anything else; never run `git checkout`, `git restore`, `git stash`, `git reset` or `git clean`. `src/App.tsx`, `src/styles.css`, `src/agent/useAgentRun.ts`, `README.md` and `package.json` are shared: check `git status --short` for each before its first edit and stop and ask if it shows changes.
- Never call OpenAI, never run `npm run verify:voice --confirm` or `RUN_LIVE_VOICE=1`, never run `verify:real` or `verify:edit`. Never read `.env`. Do not start the dev server for any reason other than what the e2e suite itself starts.
- E2E: in PowerShell, first set `$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = "$env:LOCALAPPDATA\ms-playwright\chromium_headless_shell-1243\chrome-headless-shell-win64\chrome-headless-shell.exe"` and `$env:PLAYWRIGHT_GPU = "1"`. Never download browsers or MediaPipe models.
- The e2e suite starts its own server on ports 5197/8797 and fails if they are taken. Only one session runs Playwright at a time: if the ports are taken, wait a few minutes and try again, at most three times, then report. Never stop a process you did not start.
- Run single spec files while developing. Do not run the full suite (about 25 minutes); the reviewer does.
- `npm run check` (type check + build + unit tests) must pass before the task is marked `[x]`; report the real result.
- Do not add dependencies (decision 9). If the fake-audio capture flag cannot be shown to work without calling the real service, say so and leave it to the user's first run; do not add a package.
- If a test is flaky, or a failure cannot be fixed within two or three attempts, stop and report. If the credit runs out, leave the task `[~]` and report what is done and what is missing. Never drop or simplify a requirement on your own; only the user decides cuts.
- Do not commit; the reviewer commits (suggested message: `feat(voice): add the voice panel and the opt-in real check (spec voice, task 3)`).
- User-facing strings are in the `defineText` tables with zh-TW and English; code, comments and reports are English (the report itself is Traditional Chinese).

**Requirements:** 14, 19–29, 31, 33 (UI side), 38–41, 43–45, 47, 49 (README), 51–53.

---

## Priorities, for a cut decision by the user

**Only the user decides whether anything is cut.** A Kiro session never drops or simplifies a requirement on its own, also not to save credit: it reports the problem, and the reviewer asks the user. For that decision, the priorities of `requirements.md` are: P0 is Task 1 in full, Task 2 except R18 and R37's client side, and Task 3 except the Chinese scenario B and the long-run scenario C of the real check, R25 (used time), R51's measurement and the language-switch message; P1 is those items. The real check's scenario A is P0, because the demo depends on whether GPT-Live delegates, and nothing else in this spec can show that.

## Requirement-to-task map

| Requirements | Task |
|---|---|
| 2–9, 17, 38 (constants), 47 (server table), 48 | 1 |
| 37 (request field) | 1 |
| 1, 10–13, 15, 16, 18, 21 (order), 23, 24 (events), 30, 32 (browser failures), 33–36, 37 (client side), 50 | 2 |
| 28 (audio-only request), 31 (close on leave, logic) | 2 (logic), 3 (wiring) |
| 14, 19, 20, 21 (button handler), 22, 24 (UI), 25, 26, 27, 29, 31 (wiring), 32 (messages), 33 (UI), 39, 40, 41, 47 (browser table), 52, 53 | 3 |
| 43, 44, 45 | 3 |
| 42, 46, 54, 55 | every task |
| 49 | 3 (README), reviewer (steering) |
| 51 | 2 (batching input), 3 (render batching, measurement) |
