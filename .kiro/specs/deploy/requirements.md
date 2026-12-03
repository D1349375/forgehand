# Deploy: a public demo on Render's free web service — Requirements

> Status: draft for review, written on 2026-12-03 after the user chose Render's free web service for the public demo. Nothing here was deployed to Render, and no OpenAI call was made while writing it. The numbered decisions at the end need the user's answer before the task starts; `design.md` and `tasks.md` already follow the recommendations.

## Overview

The Kiroween rules require a public URL to the working app that judges can use free of charge until the judging period ends (2027-01-29). Today the server accepts loopback connections only, so nobody else can reach it.

This spec lets one Node process serve the built front end and the agent API on a public address. Two things protect the paid parts: a site password, and daily caps on model runs and voice sessions. Every new setting is optional. With none of them set, the app behaves exactly as it does today, so local runs and the existing tests keep working.

## Goals

- One process serves the page and the API, as `npm run start` does today.
- Only people who know the site password can use the app or spend model quota.
- A daily cap limits how many model and voice calls the demo makes per UTC day.
- Local use needs no new setting.

## Out of scope

- The Codex and Claude CLI back ends on a hosted machine. They need a signed-in CLI on that machine, so the hosted demo uses the OpenAI provider.
- Accounts, sessions, per-user limits and a database. There is one shared password and in-memory counters.
- Persistent counters. They reset on restart (see R10).
- A Render blueprint file, Docker, automatic deploys and keep-alive pings.
- Certificates. Render serves the site over HTTPS.
- Any UI change. The UI checks in R14 are reported, not changed.

## Requirements

**R1. Listen address.** `HOST` sets the address the server listens on. Unset or empty means `127.0.0.1`. The accepted values are `127.0.0.1`, `::1`, `localhost`, `0.0.0.0` and `::`. Any other value stops the server at start with a message that names `HOST`.

**R2. Allowed origins.** `ALLOWED_ORIGINS` is a comma-separated list of exact origins, such as `https://forgehand-abcd.onrender.com`. The origin check accepts a listed origin in addition to the loopback origins it accepts today. Entries are trimmed and empty entries are skipped. An entry that is not exactly an `http:` or `https:` origin (scheme, host and optional port, with no path, query or trailing slash) stops the server at start. Matching compares `URL.origin` exactly.

**R3. Origin check otherwise unchanged.** With none of the new variables set, a request from any origin other than loopback still gets `403 ORIGIN_REJECTED`, and loopback requests still work.

**R4. Site password.** When `SITE_USER` and `SITE_PASSWORD` are both set, each 1 to 200 characters long, every request needs HTTP Basic credentials that match them. This covers the page, its assets and every `/api` route, except `GET /api/health` (R5). A request without matching credentials gets `401` with the header `WWW-Authenticate: Basic realm="Forgehand", charset="UTF-8"` and a short plain-text body. Setting only one of the two variables stops the server at start. The comparison is constant-time.

**R5. Health route.** `GET /api/health` answers `200 {"ok":true}` without credentials and without calling the model provider. Render's health check uses it.

**R6. Secrets stay out of output.** The password, the user name and the `Authorization` header never appear in logs, responses or error messages.

**R7. Daily model limit.** `DAILY_MODEL_LIMIT` is a positive whole number: the most model runs per UTC day, counted together across `/api/generate`, `/api/edit` and `/api/agent`. A request is counted when it passes validation and the existing busy check, just before the model work starts. A request that fails validation, or that the busy check turns away, is not counted.

**R8. Daily voice limit.** `DAILY_VOICE_LIMIT` is a positive whole number: the most voice sessions per UTC day on `POST /api/voice/session`. A session is counted after validation and just before the upstream call.

**R9. Limit answer.** Over a limit, the route answers `429` with `{ error: { code: 'DAILY_LIMIT', message } }`. The model routes also return `requestId`, as they already do for other errors. The message comes from the string table in `server/i18n/deploy.ts`, in the request's language (zh-TW or English). It says the online demo has used today's quota and asks the user to try again tomorrow. It names no internal term.

**R10. Counter rules.** Counters live in memory. They reset when the UTC day changes and when the server restarts. Unset means no limit. A value that is not a positive whole number stops the server at start.

**R11. Start log.** When `HOST` is not loopback, the start line prints the host, the port, and whether the password and each limit are on or off. It never prints their values.

**R12. Defaults unchanged.** With none of the new variables set, the server listens on loopback only, asks for no password and applies no limit, as it does today.

**R13. Deploy documentation.** The README has a "Deploy (Render)" section after "Run it locally". It gives the service settings and the environment variables, and says what the hosted demo can and cannot do (R13 details in `design.md` §7). `.env.example` lists each new variable with one short English comment.

**R14. Panels show the limit message.** The agent, create and voice panels must show the `message` of a `DAILY_LIMIT` body rather than a fixed text. This spec does not change UI code. Task 1 checks the three panels and reports the result; any change is the reviewer's decision.

## Non-functional requirements

- **N1.** No new npm dependency. Node's `crypto` module is enough.
- **N2.** Unit tests use fakes. They never call OpenAI or any other network service.
- **N3.** Chinese text appears only in `server/i18n/deploy.ts`. Startup errors are written in English, because the operator reads them in the Render log.
- **N4.** A startup error names the variable that is wrong and never prints its value.

## Decisions

- **D1.** One shared Basic-auth password, not a login page. Browsers keep Basic credentials for the origin, so the page, its workers and the `fetch` calls send them without extra code.
- **D2.** Limits count in memory and reset on restart. The OpenAI project's own budget stays the hard stop.
- **D3.** An empty variable counts as unset.
- **D4.** Startup errors are English and name the variable only.

## Decisions from review

Recorded by the reviewer on 2026-12-04 after the Task 1 session's report (Kiro, Claude Haiku 5.5, 3.08 credits; the spec and the code were written in the same session), the diff and the checks. This section wins over the text above, over `design.md` and over `tasks.md`.

1. **Why this spec exists.** The Kiroween rules ask for "a URL to your functional application" (the FAQ: "You must provide a URL to your working application"), free for the judges until the judging period ends (2027-01-29). The user has no home server, so on 2026-12-03 they chose Render's free web service, one service for the built front end and the API (Netlify was rejected because its functions stop after 60 s and cannot run the agent's event stream). Facts checked that day: 512 MB, 0.1 CPU, 750 hours a month, sleeps after 15 minutes idle (about a minute to wake), 5 GB of bandwidth and 500 build minutes a month.
2. **Accepted as built.** D1–D4; `ALLOWED_ORIGINS` entries must equal their `URL.origin` exactly (a trailing slash, an upper-case host or a path stops the server); `/api/health` sits before the password and the origin check; startup errors and the non-loopback start line are English (only `server/i18n/` may hold Chinese, and the reader is the Render log); `HOST` is checked before the model host starts. The loopback start lines keep their Chinese text, so no scan count rose.
3. **Voice does not show `DAILY_LIMIT` yet (user decision 2026-12-04: accept now, fix later).** `src/voice/webrtc-transport.ts` has no `DAILY_LIMIT` in `SERVER_CODES`, so the voice panel says the service is unavailable when the daily voice limit is used up. The agent and create panels show the server's sentence (`errorMessageFromBody`, `App.tsx` catch). The fix (one code and one panel sentence in `src/i18n/voice-text.ts`) goes into the next english-ui session that touches browser strings.
4. **Render setup.** Build `npm install && npm run build`, Start `npm run start`, Auto-Deploy off, instance type Free. Variables: `HOST=0.0.0.0`, `ALLOWED_ORIGINS` (the Render address), `SITE_USER`, `SITE_PASSWORD`, `DAILY_MODEL_LIMIT`, `DAILY_VOICE_LIMIT`, `MODEL_PROVIDER=openai`, `OPENAI_API_KEY` (entered by the user in the Render dashboard only). The first deploy (before this task) failed as expected: the server listened on loopback only. The agent through the `openai` provider has never been run against the real service; the first hosted request is its first real run.
5. **Not verified here.** That Render's proxy passes the `Authorization` header, the health check, wake time and restarts, the camera over HTTPS, Basic credentials in workers and the voice request, real OpenAI cost and the limits under real use. The session noted that with `OPENAI_API_KEY` blank the start line still said the model service is configured; that line describes `MODEL_PROVIDER` (the local `.env` chooses a CLI back end), not the voice key, so it is not a defect of this task.
6. **Checks.** `npm run check` passed (103 files; 2,647 passed, 1 skipped; 54 new tests). Full e2e suite in the reviewer's run: **165 passed, 0 failed** (39.0 min, `PLAYWRIGHT_GPU=1`). The session also started the production server on port 5599 with a placeholder password and a blank key and checked health 200, 401 with the `WWW-Authenticate` header, wrong and right passwords, and listed and unlisted origins.
