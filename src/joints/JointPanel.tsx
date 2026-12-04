import type { ReactNode } from 'react';
import { MAX_JOINTS } from '../../shared/joint';
import { useLang } from '../i18n/LanguageProvider';
import { JOINT_UI_TEXT } from '../i18n/joints';
import type { JointRow } from './card-model';
import { mouseJoinStatus } from './labels';
import type { MouseJoinState } from './mouse-join';

interface Props {
  rows: JointRow[];
  showJoints: boolean;
  mouseJoin: MouseJoinState;
  /** The latest explanation of a click that did not work (no flat face, a failed plan). */
  mouseNotice: string;
  /** A rejected joint change that has no card to show it in, for example a failed 確認接合. */
  error: string;
  /** True while an agent run is active: every manual control is disabled. */
  disabled: boolean;
  openJointId: string | null;
  onToggleShow: () => void;
  onOpen: (id: string | null) => void;
  onStart: () => void;
  onConfirmJoin: () => void;
  onNextPair: () => void;
  onCancelJoin: () => void;
  /** The open joint's card. */
  children?: ReactNode;
}

/** The 接合 panel (requirements 48, 51 to 53): the joint list, 顯示接合, the mouse join controls and, below the list, the open card. */
export function JointPanel({
  rows, showJoints, mouseJoin, mouseNotice, error, disabled, openJointId, onToggleShow, onOpen, onStart, onConfirmJoin, onNextPair, onCancelJoin, children,
}: Props) {
  const { lang } = useLang();
  const text = JOINT_UI_TEXT[lang].panel;
  const joining = mouseJoin.step !== 'off';
  const previewing = mouseJoin.step === 'preview';
  const status = mouseJoin.step === 'first' || mouseJoin.step === 'second' || mouseJoin.step === 'preview' ? mouseJoinStatus(mouseJoin.step, lang) : '';
  return <section className="panel joints-panel" aria-label={text.label}>
    <div className="panel-heading"><span className="eyebrow">{text.eyebrow}</span><span className="tag" data-testid="joint-tag">{rows.length} / {MAX_JOINTS}</span></div>
    <h2>{text.heading}</h2>
    <div className="button-group editor-actions">
      <button type="button" className={`button ${showJoints ? 'active' : ''}`} aria-pressed={showJoints} onClick={onToggleShow}>{text.showJoints}</button>
      {!joining && <button type="button" className="button" disabled={disabled || rows.length >= MAX_JOINTS} onClick={onStart}>{text.add}</button>}
      {joining && <>
        <button type="button" className="button" disabled={disabled || !previewing} onClick={onConfirmJoin}>{text.confirmJoin}</button>
        <button type="button" className="button" disabled={disabled || !(mouseJoin.step === 'preview' && mouseJoin.plan.pairs.length > 1)} onClick={onNextPair}>{text.nextPair}</button>
        <button type="button" className="button" onClick={onCancelJoin}>{text.cancelJoin}</button>
      </>}
    </div>
    {joining && <p className="notice info mouse-join-status" role="status" data-testid="mouse-join-status" data-step={mouseJoin.step}>{status}</p>}
    {mouseNotice && <p className="small-muted" data-testid="mouse-join-notice">{mouseNotice}</p>}
    {error && <p className="notice warning" role="alert">{error}</p>}
    {rows.length > 0 && <ul className="joint-list" aria-label={text.list}>{rows.map(row => <li key={row.id}>
      <button type="button" aria-pressed={row.id === openJointId} className={row.id === openJointId ? 'selected' : ''} onClick={() => onOpen(row.id === openJointId ? null : row.id)}>
        <span>{row.label}<small>{row.methodLabel}</small></span>
        <span className={`joint-state ${row.state}`}><span aria-hidden="true">{row.icon}</span>{row.stateText}</span>
      </button></li>)}</ul>}
    {rows.length === 0 && !joining && <p className="small-muted">{text.empty}</p>}
    {children}
  </section>;
}
