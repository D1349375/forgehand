# Deploy: a public demo on Render's free web service — Tasks

This spec has one task. Task 1 changes the server only (hosting settings, the site password, the health route, the daily limits, the start log), adds the README section and the `.env.example` lines, and adds two unit-test files. It changes no UI file. Requirement numbers refer to `requirements.md` (stable ids); section numbers (§) refer to `design.md`. The task is meant for one fresh Kiro session that starts without memory, so it lists what to read first and repeats the session facts.

Status legend: `[ ]` not started · `[~]` in progress · `[x]` done.

## Implementation Plan (Kiro task list)

Kiro's native checklist, so the IDE shows **Start task** on the item. The item points to its full section below: do everything that section says (Read first, Build, Tests, Done when, Session facts). The reviewer keeps the status line under the `## Task 1` heading in step with this list.

Rules for every item, whichever way it is started:

- Do not commit. Mark the item done only when everything under "Done when" passes; otherwise leave it in progress and report what is missing.
- New user-facing strings go into the `defineText` table in `server/i18n/deploy.ts`, with both Traditional Chinese and English. Chinese text is allowed only under `src/i18n/`, `shared/i18n/` and `server/i18n/`. Never raise a number in `tests/unit/i18n-scan-baseline.ts`.
- While working, run only the test files you touch (`npx vitest run <file>`). Run `npm run check` and the named e2e spec once the code is done, not after every edit.
- Never call OpenAI or any other network service. Never run `npm run verify:real`, `verify:edit` or `verify:voice`, and never set `RUN_LIVE_VOICE`. Tests use fakes only. Never read or print `.env`.
- Do not add a dependency. Node's `crypto` module is enough.
- Write comments without backslash escapes such as `\t`, `\f` or `\b` (they turn into control characters).
- Edit files with the file edit tools, not with PowerShell `Get-Content` and `Set-Content`.
- Do not revert, reformat or stage a file you did not change. Do not run `git checkout`, `git restore`, `git stash`, `git reset`, `git clean` or `git commit`.
- Write the final report in Traditional Chinese, in plain words.

- [x] 1. Hosting settings, site password, daily limits and the README
  - Full instructions: the "Task 1" section below.

## Parallel sessions and file ownership

Other Kiro sessions work in this same working tree at the same time. Their uncommitted changes are expected and are not yours. `README.md` may already show uncommitted changes from the voice spec. Add your section beside them and leave the Voice section alone. Any other changed file that the list below does not name: stop and ask.

## Task 1 — Hosting settings, site password, daily limits and the README

Status: `[x]` done

**Read first**

- `requirements.md` (all of it) and `design.md` (all of it).
- `server/app.ts`: the origin middleware, the language middleware, `modelRoute`, the `/api/agent` route, `/api/voice/session`, the static block and the error handler. Do not read `server/agent.ts`, `server/provider.ts` or the CLI providers.
- `server/index.ts`: the listen call and the start log.
- `server/i18n/voice.ts`: the model for a `defineText` table.
- `shared/i18n/lang.ts` (`langFromHeader`) and `shared/i18n/define.ts`.
- `tests/unit/voice-server.test.ts` (lines 1 to 80): the `supertest` setup and the fake fetcher. Copy the setup, not the assertions.
- `tests/unit/fidelity-rules.test.ts` (the `/api/generate` describe) and `tests/unit/i18n-server.test.ts` (the agent describe): the design and agent fixtures and the `agent-fixtures` helpers.
- `.env.example` and the README heading "Run it locally" (only that section).

**Build**

1. `server/hosting.ts` (new): `LOOPBACK_HOSTS`, `isLoopbackHost`, `HostingConfigError`, `parseHostingEnv(env)`, `basicAuthAllows(header, site)`, `createDailyCounter(limit, now)`, `DEFAULT_HOSTING`, and the types from `design.md` §3. English messages only, each naming its variable and never its value.
2. `server/i18n/deploy.ts` (new): `DEPLOY_ERRORS = defineText({ 'zh-TW': { DAILY_LIMIT: … }, en: { DAILY_LIMIT: … } })`. The zh-TW text says the online demo has used today's quota and asks the user to come back tomorrow. The English text says the same in plain words. Playful wording is fine. No internal terms.
3. `server/app.ts` (edit): add `hosting?` and `clock?` to `AppOptions`. Add the health route, the password middleware and the allowed-origin check in the places `design.md` §2 gives. Add `admitModelRun(res, requestId)` and call it in `modelRoute` and in the agent route after the busy check. Call the voice counter in `/api/voice/session` after validation. Do not change any other behaviour, and do not add Chinese text to this file.
4. `server/index.ts` (edit): parse `process.env` once with `parseHostingEnv`, pass the result as `hosting` to `createApp`, listen on `hosting.host`. For a loopback host keep the existing start lines unchanged. For any other host print one English line with the host, the port, and `on` or `off` for the password and for each limit, and keep the provider line. Do not add Chinese text to this file.
5. `.env.example` (edit): add `HOST`, `ALLOWED_ORIGINS`, `SITE_USER`, `SITE_PASSWORD`, `DAILY_MODEL_LIMIT` and `DAILY_VOICE_LIMIT`, empty by default, each with one short English comment line.
6. `README.md` (edit): add the section "Deploy (Render)" between "Run it locally" and "Tests". Write only what the app does (`design.md` §7). Do not touch the Voice section.
7. Tests: `tests/unit/deploy-hosting.test.ts` and `tests/unit/deploy-server.test.ts`, as `design.md` §8 lists.

**Tests**

- Run `npx vitest run tests/unit/deploy-hosting.test.ts` and `npx vitest run tests/unit/deploy-server.test.ts` until both pass.
- Check the limit behaviour in both languages, and the next UTC day by moving the injected clock.
- Check that a request rejected by validation, and a request turned away by the busy check, is not counted.
- Check that the password value, the user name and the `Authorization` header do not appear in any response body or error message the tests read.
- Run `npx vitest run tests/unit/i18n-scan.test.ts` once, to confirm the Chinese scan still reports no new stray lines in the files you touched.

**Check the panels (R14)**

Open `src/agent/`, the create panel (the file that calls `/api/generate`, found by search) and `src/voice/` (the voice hook and panel). For each one, find where a non-OK response body is turned into text, and check whether it shows `error.message` or a fixed text for status `429`. Report the file and line numbers. Do not change them.

**Done when**

- `npm run check` passes once, and its real result is reported (counts and duration).
- The e2e spec `tests/e2e/agent-panel.spec.ts` passes alone. Set `$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = "$env:LOCALAPPDATA\ms-playwright\chromium_headless_shell-1243\chrome-headless-shell-win64\chrome-headless-shell.exe"` and `$env:PLAYWRIGHT_GPU = "1"` first. Run only that file. Ports 5197 and 8797: if taken, wait a few minutes and retry at most three times, then report. Never stop a process you did not start.
- Every requirement R1 to R14 and N1 to N4 is met, or the report says which one is not and why.
- Then set the status line above to `` `[x]` `` and tick the Implementation Plan item.

**Session facts**

- Repository: `C:\Users\user\Desktop\yuyu\yu\Side Project\forgehand`, branch `main`. Windows 11, PowerShell, Node 22.12 or later.
- The i18n scan in `npm run check` is baseline-based: `server/app.ts` (20) and `server/index.ts` (8) are listed in `tests/unit/i18n-scan-baseline.ts`. Adding a Chinese line to either file fails the scan.
- The laptop has 2 cores and 8 GB of RAM. Playwright needs `PLAYWRIGHT_GPU=1`, or the fake camera runs at 1 to 2 fps and the test times out.
- Do not download browsers or models. Do not run `npx playwright install`.
- Other sessions edit files in the same tree. Check `git status --short` before each existing file is edited. If a file you must edit shows changes that are not yours, stop and ask.
