/**
 * Whether the user has accepted the voice notice (requirement 20, decision 7: once per browser). Same pattern as
 * src/i18n/lang-store.ts: the functions take a Storage-like object, so tests need no DOM, and a blocked storage
 * never throws. A blocked storage means the notice shows again on the next visit.
 */
export const VOICE_NOTICE_KEY = 'forgehand.voice-notice.v1';
const ACCEPTED = 'accepted';
export type ReadableStorage = Pick<Storage, 'getItem'>;
export type WritableStorage = Pick<Storage, 'setItem'>;
/** True when the notice was accepted before. Missing, unreadable or no storage gives false. */
export function loadNoticeAccepted(storage: ReadableStorage | null | undefined): boolean {
  try {
    return storage?.getItem(VOICE_NOTICE_KEY) === ACCEPTED;
  } catch {
    return false;
  }
}
/** Stores the acceptance. A full or blocked storage is ignored. */
export function saveNoticeAccepted(storage: WritableStorage | null | undefined): void {
  try {
    storage?.setItem(VOICE_NOTICE_KEY, ACCEPTED);
  } catch {
    // Not persisted; the notice shows again next time.
  }
}
