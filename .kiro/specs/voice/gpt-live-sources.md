# GPT-Live: verified facts for the voice spec

Researched by the reviewer (Claude Code) on 2026-11-30 from OpenAI's official documentation, so that the session writing the `voice` spec does not need to browse. Facts only; no recommendations. Items marked **[S]** come from a model-made summary of the long part of a page, not from the verbatim text, and must be rechecked before code depends on them. Pages show no last-updated date.

Sources:
- G: https://developers.openai.com/api/docs/guides/live
- M: https://developers.openai.com/api/docs/models/gpt-live-1.1
- P: https://developers.openai.com/api/docs/pricing
- W: https://developers.openai.com/api/docs/guides/voice-webrtc?api=live
- D: https://developers.openai.com/api/docs/guides/live-delegation
- C: https://developers.openai.com/api/docs/guides/live-conversations

## Model and price

- Model id `gpt-live-1.1` (default snapshot; the only snapshot listed). "Compared with GPT-Live-1, it transcribes speech more accurately and maintains a more consistent accent and voice across languages." `gpt-live-1` is still listed. Input and output: audio and text. Features: streaming, function_calling. No deprecation note. (M, P)
- Full-duplex: the model can listen while it speaks. (G, M)
- Price, both models: **$0.05 per minute active, $0.02 per minute standby**; "The lower standby rate applies to WebRTC sessions while inference is paused." "GPT-Live bills voice sessions per second." Creating a WebRTC session "bills 15 seconds of voice duration during initialization", credited against the duration once the session runs. "Backend model and tool usage is billed separately." (P, M, W)
- Account: "You need a project API key with access to GPT-Live." Concurrent-session limits are separate per model and shown only in the organisation's limits page (https://platform.openai.com/settings/organization/limits). The pages read do not list which usage tiers may use it. (W, M) An earlier check (2026-11-22, knowledge base) recorded "Free tier not supported" and limits Build 50, Launch 300, Grow 500; not seen again on 2026-11-30.
- Storage: `store` defaults to `false`; stored recordings are kept 30 days; with Zero Data Retention `store` is treated as `false`. **[S]** (C)

## Connecting from a browser (WebRTC)

- WebRTC is recommended for browsers; WebSocket is a supported alternative. The browser needs microphone permission and a page on HTTPS or localhost. (W, G)
- The API key stays on the server. The browser sends its SDP offer to **your own server route** (the example uses `/api/session`); the server calls **`POST /v1/live/sessions`** (SDK: `client.live.create`) with JSON `{ session: {...}, transport: { type: "webrtc", sdp: "<offer>" } }` and gets HTTP 201 `{ "session": { "id": "live_123" }, "transport": { "type": "webrtc", "sdp": "<SDP answer>" } }`. The browser gets the SDP answer and the session id, **no ephemeral key**. (The `client_secrets` and `/v1/realtime/calls` material on the WebRTC page belongs to the Realtime API, not to GPT-Live.) (W)
- Browser sequence: request the microphone; add the audio track; create a data channel labelled `"oai-events"` **before** the offer; set the local description; wait for ICE gathering; send the offer to the server; apply the answer. "Do not send `session.start` on the data channel." Wait for `session.started` on the data channel. Audio travels on the media tracks, JSON events on the data channel; do not send `session.input_audio.append` over WebRTC; omit `audio.format` in WebRTC requests. (W)
- Session fields: `model` (required, `"gpt-live-1.1"`); `instructions` (up to 16,384 tokens); `input` (prior text history: up to 128 messages and 8,192 tokens, roles `developer`, `user`, `assistant`; a `developer` message here gives a start-up greeting); `audio.output.voice` (default `marin`; the voice table lists English, Portuguese, Spanish, German, French, Hindi, Japanese, Korean; **Chinese is not in the table**); `delegation` (`{ type: "client" }` or `{ type: "responses", responses: {...} }`; omitted or `null` means client); `store`. **[S]** `session.idle_timeout_s` (integer 5–60, seconds without transcript; omit for none) and `session.wake_policy.vad_threshold` (0–1, default 0.5). No turn-detection or language field was found. (W, G, C)

## Delegation (how the voice model hands work to a backend)

- Two modes, chosen when the session is created (switching needs a new session): **Responses delegation** (GPT-Live calls a Responses model you configure: `delegation.responses.model`, `instructions`, `tools`, `tool_choice`, `parallel_tool_calls`, `max_output_tokens`, `reasoning`, `text`; changeable with `session.update`) and **client delegation** (your app does the work and sends results back). (D)
- Client mode: the session sends `session.delegation.created` with `delegation: { id, type: "delegation", target: "client" }` and `offset_ms`; **it does not contain the task text** (the app keeps context from the transcript fragments). The app answers with `session.commentary.append` (spoken, paraphrased by the model), `session.thinking.append` (background, not spoken) or `session.instructions.append` (`delegation_id: null`, session-wide); each takes `content` (plain string, up to 500 tokens per append) and `delegation_id`, and is acknowledged by `session.commentary.appended` / `session.thinking.appended` / `session.instructions.appended`, matched by `client_event_id`. The example sets `delegation.acknowledgement_delay_ms` (800). (D)
- Responses mode: `session.delegation.created` with `target: "responses"` and a `response_id`; backend events arrive in `response.event` envelopes (`response.created`, `response.output_item.done` carrying function calls, `response.completed`); results go back with `response.item.create` `{ item: { type: "function_call_output", call_id, output } }` for each pending call, then `response.create` ("Appending an item alone does not resume the backend"; errors `tool_outputs_required`, `function_call_outputs_required`). Custom function schemas are in OpenAI's function-calling guide (not read). (D)
- "Backend work can continue when the caller interrupts the assistant; your application decides whether to finish or cancel it." (G)

## Transcripts and session control

- User speech: `session.input_transcript.delta`; model speech: `session.output_transcript.delta`; fields `delta`, `start_ms`, `end_ms`. **There is no event that marks a completed turn.** (C)
- Lifecycle: `session.started`; the client sends `session.close`, keeps reading until `session.closed` (final, with `usage` incl. `seconds`, a `reason` and a session snapshot), then closes the peer connection and the microphone tracks; if the connection drops first, the final usage is unconfirmed. (W, C) **[S]** Also `session.usage.updated`, `session.paused` / `session.resumed` (idle, standby) and `error` (rejected commands, with `client_event_id`). (C)
- Mute: `session.input_audio.mute` → `session.input_audio.muted`; unmute: `session.input_audio.unmute` → `session.input_audio.unmuted`. (C)

## Language and latency

- No statement about Chinese, Traditional Chinese or zh-TW on any page read; the model page says "multilingual conversations". No latency figures. Recognition of Traditional Chinese part names and numbers is unverified and needs a real test. (M, G)
- Not read: the live prompting, WebSocket, server-controls, latency-cost and migration guides.

## Probe results (2026-11-30, measured by the reviewer and the user)

A throwaway page and Node route (in the reviewer's scratch folder, not in the repository, not committed) opened four real `gpt-live-1.1` sessions over WebRTC with `delegation: { type: "client" }`, `store: false` and short English instructions that say to delegate every design request. The user spoke English into the laptop's built-in microphone; the page answered each delegation 2 s later with a scripted `session.commentary.append`. Total billed: 15 + 88 + 88 + 32 = 223 seconds, about $0.19.

- **Access:** `POST /v1/live/sessions` answered **201** with `{ session, transport }` on a Build-tier project (US$5 of credit). No separate model application was needed.
- **Delegation fires for design requests.** "Make a wristband with a battery, a circuit board and a vibration motor." → `session.delegation.created` 0.75 s after the last input transcript delta; "Okay, now explode it" → 0.6 s after. The event carries `type`, `offset_ms`, `delegation { id, type: "delegation", target: "client" }`, `event_id`. Delegation ids look like `item_…`. `offset_ms` was 11,800 and 24,800 for events received at 13.4 s and 26.3 s after `session.started` (about 1.5 s earlier than receipt).
- **Small talk is not delegated.** "Just give me a small question" was answered directly ("what's your main goal with this box …").
- **It acknowledges at once.** Right after delegating it said "Sure — putting that wristband together now." / "Okay, doing that." and then waited.
- **`client_event_id` is rejected on `session.commentary.append`:** `error { type: "invalid_request_error", code: "unknown_parameter", param: "client_event_id" }`, and nothing was spoken. **Without it**, `{ type: "session.commentary.append", delegation_id, content }` was accepted: `session.commentary.appended` arrived (keys `type`, `start_ms`, `end_ms`, `event_id`; no `client_event_id`) and the model spoke a paraphrase of the content ("All set. The wristband's assembled with a case, battery, circuit board, and vibration module." / "Done — the bracelet is shown in exploded view."). This contradicts the earlier note above that acknowledgements are matched by `client_event_id`.
- **Events seen:** `session.started` (keys `event_id`, `type`, `session`), `session.input_transcript.delta`, `session.output_transcript.delta`, `session.delegation.created`, `session.commentary.appended`, `session.usage.updated` (every 15 s, `usage { active_seconds, paused_seconds, seconds }`), `error`, `session.closed` (`reason: "close_requested"`, `usage`). `paused_seconds` stayed 0 throughout, including about 45 s of silence; no `session.paused` was seen (the service idle timeout was not set in these sessions).
- **Recognition (one speaker, a Taiwanese accent, English):** "smart bracelet" was heard as "small box", "haptic motor" as "hot-plate motor", "PCB" correctly. "wristband", "circuit board", "vibration motor" were heard correctly. Chinese was not tested.
- **Microphone:** Chrome's default input was a virtual "Steam Streaming Microphone" that delivers silence; the session then stayed active and billed with no transcript at all. Picking the built-in microphone in `chrome://settings/content/microphone` fixed it.
