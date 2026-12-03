import { z } from 'zod';
/*
 * Events on the GPT-Live data channel (voice design section 4, decision 16 in requirements.md).
 * Inbound events are parsed loosely: only the fields the browser reads are kept, and a field that the
 * docs or the probe did not confirm is optional, so a missing or odd field gives a valid event with
 * null, or null for the whole event when the event type or a required id is missing. Nothing throws.
 * Outbound events carry no client_event_id: the probe showed the service rejects that field on
 * session.commentary.append, and acknowledgements are matched by order.
 */
/** Text or a number that may be missing: any other value reads as null. */
const Str = z.string().nullable().catch(null);
const Ms = z.number().finite().nullable().catch(null);
const Delta = z.object({ delta: z.string(), start_ms: Ms, end_ms: Ms });
const DelegationCreated = z.object({
  delegation: z.object({ id: z.string().min(1) }),
  offset_ms: Ms,
});
const Closed = z.object({
  reason: Str,
  usage: z.object({ seconds: Ms }).optional().catch(undefined),
});
const UsageUpdated = z.object({
  usage: z.object({ seconds: Ms }).optional().catch(undefined),
});
const ErrorEvent = z.object({
  error: z.object({ code: Str }).optional().catch(undefined),
});
/** Acknowledgements the browser does not act on. Matched by order, never by id (decision 16). */
export type AckType = 'session.commentary.appended' | 'session.thinking.appended' | 'session.instructions.appended';
/** A parsed inbound event. Fields are null when the service did not send them. */
export type LiveEvent =
  | { type: 'session.started' }
  | { type: 'session.input_transcript.delta'; delta: string; startMs: number | null; endMs: number | null }
  | { type: 'session.output_transcript.delta'; delta: string; startMs: number | null; endMs: number | null }
  | { type: 'session.delegation.created'; delegationId: string; offsetMs: number | null }
  | { type: AckType }
  | { type: 'session.input_audio.muted' }
  | { type: 'session.input_audio.unmuted' }
  | { type: 'session.paused' }
  | { type: 'session.resumed' }
  | { type: 'session.usage.updated'; usageSeconds: number | null }
  | { type: 'session.closed'; reason: string | null; usageSeconds: number | null }
  | { type: 'error'; code: string | null };
const ACK_TYPES: readonly AckType[] = [
  'session.commentary.appended',
  'session.thinking.appended',
  'session.instructions.appended',
];
/**
 * Reads one inbound data-channel message. Accepts the raw string or an already parsed value.
 * Returns null for malformed JSON, a missing or unknown type, or a payload missing a required field.
 */
export function parseLiveEvent(input: unknown): LiveEvent | null {
  let raw: unknown = input;
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input);
    } catch {
      return null;
    }
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const type = (raw as { type?: unknown }).type;
  if (typeof type !== 'string') return null;
  switch (type) {
    case 'session.started':
      return { type };
    case 'session.input_transcript.delta': {
      const parsed = Delta.safeParse(raw);
      if (!parsed.success) return null;
      return { type, delta: parsed.data.delta, startMs: parsed.data.start_ms, endMs: parsed.data.end_ms };
    }
    case 'session.output_transcript.delta': {
      const parsed = Delta.safeParse(raw);
      if (!parsed.success) return null;
      return { type, delta: parsed.data.delta, startMs: parsed.data.start_ms, endMs: parsed.data.end_ms };
    }
    case 'session.delegation.created': {
      const parsed = DelegationCreated.safeParse(raw);
      if (!parsed.success) return null;
      return { type, delegationId: parsed.data.delegation.id, offsetMs: parsed.data.offset_ms };
    }
    case 'session.input_audio.muted':
    case 'session.input_audio.unmuted':
    case 'session.paused':
    case 'session.resumed':
      return { type };
    case 'session.closed': {
      const parsed = Closed.safeParse(raw);
      if (!parsed.success) return null;
      return { type, reason: parsed.data.reason, usageSeconds: parsed.data.usage?.seconds ?? null };
    }
    case 'session.usage.updated': {
      const parsed = UsageUpdated.safeParse(raw);
      if (!parsed.success) return null;
      return { type, usageSeconds: parsed.data.usage?.seconds ?? null };
    }
    case 'error': {
      const parsed = ErrorEvent.safeParse(raw);
      if (!parsed.success) return null;
      return { type, code: parsed.data.error?.code ?? null };
    }
    default:
      if ((ACK_TYPES as readonly string[]).includes(type)) return { type: type as AckType };
      return null;
  }
}
/** Outbound events. None carries client_event_id (decision 16). */
export type LiveOutbound =
  | { type: 'session.commentary.append'; delegation_id: string; content: string }
  | { type: 'session.instructions.append'; delegation_id: null; content: string }
  | { type: 'session.input_audio.mute' }
  | { type: 'session.input_audio.unmute' }
  | { type: 'session.close' };
/** Speech the model says about a delegated task (requirement 15). */
export const commentaryAppend = (delegationId: string, content: string): LiveOutbound => ({
  type: 'session.commentary.append',
  delegation_id: delegationId,
  content,
});
/** Session-wide context the model reads but does not say at once (requirement 18). */
export const instructionsAppend = (content: string): LiveOutbound => ({
  type: 'session.instructions.append',
  delegation_id: null,
  content,
});
export const inputAudioMute = (): LiveOutbound => ({ type: 'session.input_audio.mute' });
export const inputAudioUnmute = (): LiveOutbound => ({ type: 'session.input_audio.unmute' });
export const sessionClose = (): LiveOutbound => ({ type: 'session.close' });
