# Deploy: a public demo on Render's free web service — Design

> Status: draft for review. Requirement numbers (R, N, D) refer to `requirements.md`. Section numbers (§) refer to this file.

## 1. Where each piece lives

| Piece | File | Notes |
|---|---|---|
| Parse and validate the new variables | `server/hosting.ts` (new) | Pure functions, no Express. Returns a plain `HostingOptions` object. |
| Password, origin list, health route, limit answers | `server/app.ts` (edited) | Middleware inside `createApp`. |
| Strings of the `DAILY_LIMIT` answer | `server/i18n/deploy.ts` (new) | `defineText`, zh-TW and English. |
| Read the environment once, listen on `HOST`, print the start line | `server/index.ts` (edited) | Passes the parsed options to `createApp`. |
| Counter with a clock | `server/hosting.ts` | `createDailyCounter(limit, now)`. Tests move `now`. |

`createApp` gets the parsed options through `AppOptions`:

```ts
export interface AppOptions {
  // ...existing fields...
  /** Hosting settings (deploy spec). Absent means the defaults: loopback, no password, no limits. */
  hosting?: HostingOptions;
  /** The clock of the daily counters. Tests replace it to move the UTC day. */
  clock?: () => Date;
}
```

Nothing outside `server/` reads the environment for these settings. The browser code does not change.

## 2. Order of the middleware

1. `app.disable('x-powered-by')` (unchanged).
2. `app.get('/api/health', …)` answers `200 {"ok":true}`. It sits before the password check, so the health check never needs credentials and never reaches the provider (R5).
3. The password middleware, only when `hosting.site` is set. A request without a matching `Authorization` header gets `401`. Because this runs before the headers middleware, the 401 sets `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` and `WWW-Authenticate` itself.
4. The existing headers and origin middleware, in the same place. The origin check now also accepts `hosting.allowedOrigins` (R2, R3).
5. The language middleware, the JSON parsers, the routes and the static block, all unchanged in order.

So every route, the static files and the 404 for unknown `/api` paths sit behind step 3 (R4). The only exception is step 2.

## 3. Data shapes

```ts
export interface SiteLogin { user: string; password: string }

export interface HostingOptions {
  /** The listen address (R1). */
  host: string;
  /** Normalized origins (`URL.origin`), without loopback (R2). */
  allowedOrigins: readonly string[];
  /** Present only when both site variables are set (R4). */
  site?: SiteLogin;
  /** Present only when the variable is set (R7, R8). */
  dailyModelLimit?: number;
  dailyVoiceLimit?: number;
}

export const DEFAULT_HOSTING: HostingOptions = { host: '127.0.0.1', allowedOrigins: [] };
```

`parseHostingEnv(env)` takes `process.env`-like input and returns `HostingOptions`. It throws `HostingConfigError` (an `Error` subclass) with an English message. An empty value counts as unset (D3). The `.env` file is read by `dotenv` as today, and nothing new is read from it.

Validation rules:

- `HOST` (trimmed): one of the five listed values, otherwise the error names `HOST`.
- `ALLOWED_ORIGINS`: split on `,`, trimmed, empty entries skipped. Each entry must parse as a URL with protocol `http:` or `https:` and must equal its own `URL.origin`. This rejects paths, queries, a trailing slash and upper-case letters in the host. The error names the variable and shows the required form, but does not print the entry.
- `SITE_USER`, `SITE_PASSWORD`: both or neither. Each is 1 to 200 characters (counted in code points). The value is used as typed; it is not trimmed.
- `DAILY_MODEL_LIMIT`, `DAILY_VOICE_LIMIT` (trimmed): digits only, and the value is greater than 0 and a safe integer. Otherwise the error names the variable.

## 4. The password check

```ts
export function basicAuthAllows(header: string | undefined, site: SiteLogin): boolean
```

- The header must start with `Basic ` (scheme in any case). The rest is base64, decoded as UTF-8.
- The text is split at the first `:`. The user name is before it and the password is after it, so a password may contain `:`.
- Both sides are compared as SHA-256 digests with `crypto.timingSafeEqual`. Both comparisons run before the result is combined, so a wrong user name does not skip the password comparison. Hashing first makes the two buffers the same length, so length differences leak nothing (R4).
- A missing, malformed or non-Basic header returns `false`.

The middleware sends the 401 body `Authentication required.` as plain text. It never includes the header, the user name or the password (R6).

## 5. The daily counter

```ts
export function createDailyCounter(limit: number, now: () => Date = () => new Date()) {
  // take(): true when this run is allowed and has been counted; false when the day's limit is used.
}
```

- The day key is `now().toISOString().slice(0, 10)`, which is the UTC date.
- The counter resets lazily: `take()` compares the current day key with the stored one and clears the count when it changed. No timer runs.
- There is one counter for model runs and one for voice sessions. Both are created in `createApp` from `hosting` and `clock`. An unset limit means no counter is created.

## 6. Where the limits are checked

- **Model runs.** A helper `admitModelRun(res, requestId)` calls `take()`. It returns `false` after it has sent the 429, and the caller returns at once. `modelRoute` calls it after its busy check and before `work(...)`. The agent route calls it after its busy check and before `agentRoute(...)`. The busy check therefore runs first, so a BUSY request is never counted (R7).
- **Voice.** `POST /api/voice/session` calls `take()` after `VoiceSessionRequestSchema` validation and before the abort controller and the upstream call (R8).
- **The answer.** `{ error: { code: 'DAILY_LIMIT', message }, requestId? }` with status `429`. The message comes from `DEPLOY_ERRORS[lang].DAILY_LIMIT`, where `lang` is the request language (`requestLang(res)`) (R9).

## 7. The README and `.env.example`

The README section "Deploy (Render)" states the following, and nothing beyond what the app does:

- Service type: Web Service, Free instance. Build Command `npm install && npm run build`. Start Command `npm run start`. Auto-Deploy off.
- The environment variables: `HOST=0.0.0.0`, `ALLOWED_ORIGINS`, `SITE_USER`, `SITE_PASSWORD`, `DAILY_MODEL_LIMIT`, `DAILY_VOICE_LIMIT`, `MODEL_PROVIDER=openai`, `OPENAI_API_KEY` and the optional `OPENAI_MODEL`. Render sets `PORT` itself.
- The Codex and Claude CLI back ends need a signed-in CLI on the machine, so they do not run on a host like this.
- The free instance sleeps after 15 minutes without traffic and takes about a minute to wake.
- The limits reset on restart. The OpenAI project's own budget is the hard stop.
- The camera works because the site is served over HTTPS.

`.env.example` gets one English comment line per new variable. The variables are empty by default, so the file keeps working locally.

## 8. Tests

Two new files, both in `tests/unit/`:

- `deploy-hosting.test.ts`: parsing (defaults, each valid and invalid value, one-of-two password, the empty-is-unset rule, error messages without values), `basicAuthAllows` (right, wrong, `:` in the password, other scheme, bad base64, no header), `createDailyCounter` (limit, next day).
- `deploy-server.test.ts`: `supertest` against `createApp`, with a fake provider and a fake voice fetcher. It covers the origin rules with no variables set and with `ALLOWED_ORIGINS`, the password (401 with the header, wrong password, right password on `/api/status` and on a file in a temporary `staticDirectory`), `GET /api/health`, the model limit across generate, edit and agent (both languages, then the next UTC day), the voice limit, and that a request rejected by validation or by the busy check is not counted.

No test calls a real service. The model fake answers with the same design and plan fixtures the existing tests use.

## 9. Risks

- **Browser caching of Basic credentials.** Once the user enters the password, the browser sends it on same-origin requests, including `fetch`, the voice session call and the Web Workers loaded from the same origin. This is wanted, and nothing needs to change in the browser.
- **Cross-origin calls are not covered by the password.** WebRTC to OpenAI and the MediaPipe model downloads from Google are separate origins. They send no Basic credentials and are not affected by the password.
- **Render's proxy.** Whether Render forwards the `Authorization` header unchanged is not known from the code. Only a real deploy can show it. Task 1 cannot check it.
- **Limits in memory.** A restart resets them. The README says so (R10).
- **`HOST` with `npm run dev`.** The development mode starts Vite on `127.0.0.1`. The host setting is meant for `npm run start`, and the start code does not stop a non-loopback `HOST` in development mode. Render runs production mode.
- **Startup checks.** The server stops with a message on bad values. Render's log shows the message, and the message never includes a password.
