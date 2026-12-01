import type { ReactNode, Ref } from 'react';
import type { Lang } from '../../shared/i18n/lang';
import { STATUS_TEXT } from '../i18n/workbench-text';
import type { ArmTrackingStats } from '../try-on/useArmTracking';

export interface StatusBarProps {
  lang: Lang;
  rootRef?: Ref<HTMLElement>;
  /** The workbench message (today's `.generation-status`). */
  message: string;
  /** The running generate or edit request, or null. */
  busy: null | 'generate' | 'edit';
  elapsed: number;
  onCancelRequest: () => void;
  /** The hand status line, or null when there is none. */
  hand: { state: string; text: string } | null;
  /** The try-on status line with the tracker's numbers, or null while 試戴 is off. */
  tryOn: { state: string; text: string; warning: boolean; stats: ArmTrackingStats | null } | null;
  cameraError: string;
  renderError: string;
  /** The line of a moment (decision 11): what is happening, and what to do next. */
  tone?: ReactNode;
  /** Goes inside the camera error's alert, after its message (decision 11). */
  cameraErrorTone?: ReactNode;
}

/** The status bar above the tray (requirement 7): message, request cancel, hand and try-on status, errors, hints. */
export function StatusBar(props: StatusBarProps) {
  const text = STATUS_TEXT[props.lang];
  const message = props.busy ? text.busy({ message: props.message, seconds: props.elapsed.toFixed(1) }) : props.message;
  const stats = props.tryOn?.stats ?? null;
  return <footer className="status-bar" ref={props.rootRef} aria-label={text.label}>
    <div className="generation-status" aria-live="polite" role="status"><span className={`status-dot ${props.busy ? 'pulsing' : ''}`} /><span>{message}</span>
      {props.busy && <button type="button" className="text-button" onClick={props.onCancelRequest}>{props.busy === 'edit' ? text.cancelEdit : text.cancelGenerate}</button>}</div>
    {props.tone}
    {props.hand && <p className={`notice hand-status ${['error', 'slow'].includes(props.hand.state) ? 'warning' : ''}`} role="status" data-testid="hand-status" data-state={props.hand.state}>{props.hand.text}</p>}
    {props.tryOn && <p className={`notice ${props.tryOn.warning ? 'warning' : ''}`} role="status" data-testid="try-on-status" data-state={props.tryOn.state}>{props.tryOn.text}
      {stats && <span className="small-muted" data-testid="try-on-stats">{text.stats({ delegate: stats.delegate, fps: stats.fps.toFixed(0), ms: stats.inferenceMs.toFixed(0), hands: stats.handFps.toFixed(0), arm: stats.armFps.toFixed(0) })}{stats.source && text.armSource({ source: stats.source === 'elbow' ? text.sourceElbow : text.sourceHand })}</span>}</p>}
    {props.cameraError && <div className="notice warning" role="alert"><span>{props.cameraError}</span>{props.cameraErrorTone}</div>}
    {props.renderError && <p className="notice warning" role="alert">{props.renderError}</p>}
    <p className="status-hint"><span>{text.hint}</span><span>{text.disclaimer}</span></p>
  </footer>;
}
