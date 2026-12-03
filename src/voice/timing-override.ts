import { DEFAULT_TIMING, type VoiceTiming } from './session';
/**
 * The test-only timing override (design section 13, risk 6). `?voice-timings=<JSON object>` shortens the idle, cap and
 * hint timers so the e2e suite does not wait minutes. It is read only when the Vite mode is not `production`, and only
 * known keys with non-negative numbers are kept. Nothing else in the page reads the query.
 */
const KEYS = Object.keys(DEFAULT_TIMING) as Array<keyof VoiceTiming>;
export function voiceTimingOverride(search: string, mode: string): Partial<VoiceTiming> {
  if (mode === 'production') return {};
  const raw = new URLSearchParams(search).get('voice-timings');
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const values = parsed as Record<string, unknown>;
  const override: Partial<VoiceTiming> = {};
  for (const key of KEYS) {
    const value = values[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) override[key] = value;
  }
  return override;
}
