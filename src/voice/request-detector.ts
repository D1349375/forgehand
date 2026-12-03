import type { Timers } from './transport';
/**
 * Decides when a voice request is complete (requirement 12, requirement 13, design section 6).
 * GPT-Live sends no "turn finished" event. A request closes when a delegation event arrived AND the input
 * transcript has been quiet for settleMs, or when settleMaxMs has passed since the first delegation event.
 * This module is the only place that decides it, so the trigger can change without touching the controller.
 */
export interface DetectedRequest {
  /** Every delegation id merged into this request. Each one gets the commentary (decision 16). */
  delegationIds: string[];
  /** The user's words since the previous request, trimmed and cut to the last maxChars characters. May be empty. */
  text: string;
}
export interface RequestDetectorOptions {
  timers: Timers;
  settleMs: number;
  settleMaxMs: number;
  maxChars: number;
  onRequest(request: DetectedRequest): void;
}
/** The last `max` characters of `text`, counted by code point so no character is split. */
export function tailChars(text: string, max: number): string {
  if (text.length <= max) return text;
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(-max).join('') : text;
}
export class RequestDetector {
  private buffer = '';
  private seen = new Set<string>();
  private waiting: { delegationIds: string[] } | null = null;
  private quietHandle: unknown = null;
  private maxHandle: unknown = null;
  constructor(private readonly options: RequestDetectorOptions) {}
  /** One input transcript fragment. Restarts the quiet wait while a delegation is waiting. */
  addText(fragment: string): void {
    if (fragment === '') return;
    this.buffer = tailChars(this.buffer + fragment, this.options.maxChars);
    if (this.waiting) this.armQuiet();
  }
  /**
   * A `session.delegation.created` event. A repeated id is ignored. A second id that arrives before the
   * request closes joins the same request, so one agent run answers both ids.
   */
  delegation(delegationId: string): void {
    if (this.seen.has(delegationId)) return;
    this.seen.add(delegationId);
    if (this.waiting) {
      this.waiting.delegationIds.push(delegationId);
      this.armQuiet();
      return;
    }
    this.waiting = { delegationIds: [delegationId] };
    this.maxHandle = this.options.timers.setTimeout(() => this.close(), this.options.settleMaxMs);
    this.armQuiet();
  }
  /** Drops the buffer, the waiting request and every timer (used when the session ends). */
  reset(): void {
    this.clearTimers();
    this.buffer = '';
    this.waiting = null;
    this.seen.clear();
  }
  private armQuiet(): void {
    this.clearQuiet();
    this.quietHandle = this.options.timers.setTimeout(() => this.close(), this.options.settleMs);
  }
  private clearQuiet(): void {
    if (this.quietHandle !== null) this.options.timers.clearTimeout(this.quietHandle);
    this.quietHandle = null;
  }
  private clearTimers(): void {
    this.clearQuiet();
    if (this.maxHandle !== null) this.options.timers.clearTimeout(this.maxHandle);
    this.maxHandle = null;
  }
  private close(): void {
    const waiting = this.waiting;
    if (!waiting) return;
    this.clearTimers();
    this.waiting = null;
    const text = tailChars(this.buffer.trim(), this.options.maxChars);
    this.buffer = '';
    this.options.onRequest({ delegationIds: waiting.delegationIds, text });
  }
}
