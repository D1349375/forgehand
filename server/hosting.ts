import { createHash, timingSafeEqual } from 'node:crypto';

/*
 * Hosting settings for a public demo (deploy spec). Every setting is optional. With none of them set,
 * the server listens on loopback, asks for no password and applies no limit, as it did before.
 * Startup errors are English and name the variable only (deploy N3, N4).
 */

/** Addresses the server may listen on (deploy R1). */
export const LOOPBACK_HOSTS: readonly string[] = ['127.0.0.1', '::1', 'localhost'];
const LISTEN_HOSTS: readonly string[] = [...LOOPBACK_HOSTS, '0.0.0.0', '::'];

export const isLoopbackHost = (host: string): boolean => LOOPBACK_HOSTS.includes(host);

export interface SiteLogin { user: string; password: string }

export interface HostingOptions {
  /** The address the server listens on (R1). */
  host: string;
  /** Normalized origins (`URL.origin`) that the origin check accepts besides loopback (R2). */
  allowedOrigins: readonly string[];
  /** Present only when both site variables are set (R4). */
  site?: SiteLogin;
  /** Present only when the variable is set (R7). */
  dailyModelLimit?: number;
  /** Present only when the variable is set (R8). */
  dailyVoiceLimit?: number;
}

/** The options when no hosting variable is set. */
export const DEFAULT_HOSTING: HostingOptions = { host: '127.0.0.1', allowedOrigins: [] };

export class HostingConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HostingConfigError';
  }
}

export type HostingEnv = Readonly<Record<string, string | undefined>>;

const SITE_VALUE_MAX = 200;
const DIGITS = /^\d+$/;

/** A setting with surrounding spaces removed. An empty value counts as unset (D3). */
function readTrimmed(env: HostingEnv, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

/** A password value as typed, without trimming. An empty value counts as unset (D3). */
function readAsTyped(env: HostingEnv, name: string): string | undefined {
  const value = env[name];
  return value ? value : undefined;
}

function parseOrigins(raw: string | undefined): readonly string[] {
  if (raw === undefined) return [];
  const origins = raw.split(',').map(entry => entry.trim()).filter(entry => entry !== '').map(entry => {
    try {
      const url = new URL(entry);
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin === entry) return url.origin;
    } catch {
      // Handled below: the entry is not a URL at all.
    }
    throw new HostingConfigError('ALLOWED_ORIGINS has an entry that is not an exact http or https origin. '
      + 'Write each entry as scheme://host with an optional :port and no path, for example https://forgehand-abcd.onrender.com');
  });
  return [...new Set(origins)];
}

function parseSite(env: HostingEnv): SiteLogin | undefined {
  const user = readAsTyped(env, 'SITE_USER');
  const password = readAsTyped(env, 'SITE_PASSWORD');
  if (user === undefined && password === undefined) return undefined;
  if (user === undefined || password === undefined) {
    throw new HostingConfigError('SITE_USER and SITE_PASSWORD must be set together, or both left empty.');
  }
  if ([...user].length > SITE_VALUE_MAX) throw new HostingConfigError(`SITE_USER must be 1 to ${SITE_VALUE_MAX} characters.`);
  if ([...password].length > SITE_VALUE_MAX) throw new HostingConfigError(`SITE_PASSWORD must be 1 to ${SITE_VALUE_MAX} characters.`);
  return { user, password };
}

function parseLimit(env: HostingEnv, name: string): number | undefined {
  const raw = readTrimmed(env, name);
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!DIGITS.test(raw) || !Number.isSafeInteger(value) || value < 1) {
    throw new HostingConfigError(`${name} must be a positive whole number, or left empty for no limit.`);
  }
  return value;
}

/** Reads and validates the hosting variables. Throws `HostingConfigError` on the first invalid value. */
export function parseHostingEnv(env: HostingEnv): HostingOptions {
  const host = readTrimmed(env, 'HOST') ?? DEFAULT_HOSTING.host;
  if (!LISTEN_HOSTS.includes(host)) {
    throw new HostingConfigError('HOST must be one of 127.0.0.1, ::1, localhost, 0.0.0.0 or ::.');
  }
  const allowedOrigins = parseOrigins(readTrimmed(env, 'ALLOWED_ORIGINS'));
  const site = parseSite(env);
  const dailyModelLimit = parseLimit(env, 'DAILY_MODEL_LIMIT');
  const dailyVoiceLimit = parseLimit(env, 'DAILY_VOICE_LIMIT');
  return {
    host,
    allowedOrigins,
    ...(site ? { site } : {}),
    ...(dailyModelLimit !== undefined ? { dailyModelLimit } : {}),
    ...(dailyVoiceLimit !== undefined ? { dailyVoiceLimit } : {}),
  };
}

const sha256 = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest();

/**
 * Checks an `Authorization` header against the site login (deploy R4). The user name ends at the first `:`,
 * so the password may contain `:`. Both sides are hashed first, which makes the buffers equal in length,
 * and both comparisons run before the result is combined.
 */
export function basicAuthAllows(header: string | undefined, site: SiteLogin): boolean {
  if (typeof header !== 'string' || !/^basic /i.test(header)) return false;
  const decoded = Buffer.from(header.slice('Basic '.length).trim(), 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 0) return false;
  const userMatches = timingSafeEqual(sha256(decoded.slice(0, colon)), sha256(site.user));
  const passwordMatches = timingSafeEqual(sha256(decoded.slice(colon + 1)), sha256(site.password));
  return userMatches && passwordMatches;
}

export interface DailyCounter {
  /** True when this run is allowed and has been counted. False when the day's limit is used up. */
  take(): boolean;
}

/**
 * A count per UTC day, with an injectable clock (deploy §5). The count resets lazily when the UTC date
 * changes, so no timer runs. The counter lives in memory and resets on restart (R10).
 */
export function createDailyCounter(limit: number, now: () => Date = () => new Date()): DailyCounter {
  let day = '';
  let used = 0;
  return {
    take() {
      const today = now().toISOString().slice(0, 10);
      if (today !== day) {
        day = today;
        used = 0;
      }
      if (used >= limit) return false;
      used += 1;
      return true;
    },
  };
}
