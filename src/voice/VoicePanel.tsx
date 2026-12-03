import { useEffect, useRef } from 'react';
import type { Lang } from '../../shared/i18n/lang';
import { IDLE_STOP_MS, PRICE_ACTIVE_PER_MIN, SESSION_CAP_MS } from '../../shared/voice';
import { VOICE_TEXT } from '../i18n/voice-text';
import type { VoiceUi } from './useVoice';
import type { VoiceMessageCode } from './state';
/**
 * The voice panel (design section 7; requirements 19 to 27, 32 to 35). It takes its state and its actions as props and
 * shows plain text only: transcript lines are never parsed as HTML. The panel content sits in the right dock, which
 * keeps it mounted while closed, so a live session is not stopped by closing the panel.
 */
interface Props {
  voice: VoiceUi;
  lang: Lang;
}
const pad = (value: number): string => String(value).padStart(2, '0');
/** Elapsed seconds as m:ss (or h:mm:ss past an hour; a session is capped at ten minutes anyway). */
export function formatElapsed(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${pad(minutes % 60)}:${pad(seconds % 60)}`;
}
/** The price in the notice, from the one constant (requirement 38): "0.05" for $0.05 a minute. */
export const NOTICE_PRICE = PRICE_ACTIVE_PER_MIN.toFixed(2);
export function VoicePanel({ voice, lang }: Props) {
  const text = VOICE_TEXT[lang];
  const { state, status } = voice;
  const live = state.phase === 'live';
  const acceptRef = useRef<HTMLButtonElement>(null);
  const transcriptRef = useRef<HTMLOListElement>(null);
  // The notice takes the focus when it appears, so the keyboard user meets the choice at once.
  useEffect(() => {
    if (voice.noticeOpen) acceptRef.current?.focus();
  }, [voice.noticeOpen]);
  // The newest line stays in view.
  useEffect(() => {
    const list = transcriptRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [state.lines]);
  const message = state.message;
  return <section className="voice-panel" data-testid="voice-panel" data-status={status}>
    <div className="voice-controls">
      <button type="button" className={`button ${live ? 'active' : 'primary'} voice-toggle`} data-testid="voice-toggle"
        aria-pressed={live} onClick={voice.press}>
        {state.phase === 'off' ? text.toggleStart : text.toggleStop}
      </button>
      {live && <button type="button" className={`button ghost voice-mute ${state.muted ? 'active' : ''}`} data-testid="voice-mute"
        aria-pressed={state.muted} onClick={voice.toggleMute}>{text.mute}</button>}
    </div>
    {voice.noticeOpen && <div className="notice voice-notice" data-testid="voice-notice">
      <p>{text.notice.body({ price: NOTICE_PRICE })}</p>
      <div className="button-group">
        <button type="button" className="button primary" ref={acceptRef} onClick={voice.acceptNotice}>{text.notice.agree}</button>
        <button type="button" className="button ghost" onClick={voice.cancelNotice}>{text.notice.decline}</button>
      </div>
    </div>}
    <p className="voice-state" data-testid="voice-state" role="status" aria-live="polite">
      <span className={`status-dot ${status === 'listening' || status === 'speaking' || status === 'working' ? 'pulsing' : ''}`} aria-hidden="true" />
      <span className="voice-state-name">{text.states[status]}</span>
      {live && <span className="voice-elapsed">{text.elapsed({ time: formatElapsed(state.elapsedS) })}</span>}
      {live && state.waiting && status !== 'waiting' && <span className="voice-reminder">{text.states.waiting}</span>}
      {live && <span className="voice-reminder">{text.reminder}</span>}
    </p>
    {live && <p className="small-muted voice-mic" data-testid="voice-mic">
      {text.mic({ name: state.micLabel || text.micUnknown })}
    </p>}
    {live && state.micHint && <p className="voice-hint" data-testid="voice-hint">{text.micHint}</p>}
    {live && state.capWarning && <p className="voice-hint" data-testid="voice-cap-warning">{text.capWarning}</p>}
    {message && <p className={message.kind === 'error' ? 'notice warning voice-message' : 'voice-message small-muted'}
      data-testid="voice-message" role={message.kind === 'error' ? 'alert' : undefined}>
      {messageText(lang, message.code)}
    </p>}
    {state.phase === 'off' && state.usedS !== null && <p className="small-muted voice-used" data-testid="voice-used">
      {text.used({ seconds: state.usedS })}
    </p>}
    <ol className="voice-transcript" data-testid="voice-transcript" aria-label={text.transcript} ref={transcriptRef}>
      {state.lines.map(line => <li key={line.id} data-side={line.side} className="voice-line">
        <span className="voice-speaker">{text.speaker[line.side]}</span>
        <span className="voice-text">{line.text}</span>
      </li>)}
    </ol>
  </section>;
}
/** The sentence for a message code. The two codes with a duration get the constant's minutes. */
function messageText(lang: Lang, code: VoiceMessageCode): string {
  const messages = VOICE_TEXT[lang].messages;
  switch (code) {
    case 'stopped_idle':
      return messages.stopped_idle({ minutes: IDLE_STOP_MS / 60_000 });
    case 'stopped_cap':
      return messages.stopped_cap({ minutes: SESSION_CAP_MS / 60_000 });
    default:
      return messages[code];
  }
}
