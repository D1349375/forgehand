import type { DetailMode } from '../../shared/edit';
import type { Lang } from '../../shared/i18n/lang';
import { DetailModeSwitch } from '../fidelity/DetailModeSwitch';
import { CREATE_TEXT } from '../i18n/workbench-text';

export interface CreatePanelProps {
  lang: Lang;
  detailMode: DetailMode;
  onDetailMode: (mode: DetailMode) => void;
  /** True while an agent run is active: every manual control is disabled. */
  agentActive: boolean;
  /** There is an active object, so the edit tab exists. */
  hasActive: boolean;
  editing: boolean;
  onMode: (mode: 'edit' | 'create') => void;
  prompt: string;
  onPrompt: (text: string) => void;
  onGenerate: () => void;
  instruction: string;
  onInstruction: (text: string) => void;
  onEdit: () => void;
  selectedNames: readonly string[];
  atLimit: boolean;
  maxObjects: number;
  error: string;
  /** What 重試 repeats. */
  retryKind: 'edit' | 'generate';
  onRetry: () => void;
  clarify: string;
  editSummary: { changes: string; explanation: string } | null;
  conflict: { partNames: readonly string[] } | null;
  onApplyConflict: () => void;
  onKeepConflict: () => void;
  pending: { explanation: string; assumptions: readonly string[] } | null;
  onAcceptPending: () => void;
  onCancelPending: () => void;
  service: { configured: boolean; providerLabel: string; model: string; reason?: string } | null;
  onRecheck: () => void;
}

/** The 生成與修改 panel: today's prompt panel, moved. State and handlers stay in `App`. */
export function CreatePanel(props: CreatePanelProps) {
  const text = CREATE_TEXT[props.lang];
  const { agentActive, editing } = props;
  return <section className="panel prompt-panel">
    <DetailModeSwitch value={props.detailMode} onChange={props.onDetailMode} disabled={agentActive} />
    {props.hasActive && <div className="mode-switch" role="tablist" aria-label={text.modeLabel}>
      <button role="tab" aria-selected={editing} className={editing ? 'active' : ''} onClick={() => props.onMode('edit')}>{text.tabEdit}</button>
      <button role="tab" aria-selected={!editing} className={!editing ? 'active' : ''} onClick={() => props.onMode('create')}>{text.tabCreate}</button>
    </div>}
    {editing ? <>
      <span className="eyebrow">{text.editEyebrow}</span><h2>{text.editHeading}</h2><p className="muted">{text.editHint}</p>
      <form onSubmit={event => { event.preventDefault(); props.onEdit(); }}>
        <label htmlFor="instruction">{text.editLabel}</label>
        <textarea id="instruction" value={props.instruction} maxLength={4000} disabled={agentActive} onChange={event => props.onInstruction(event.target.value)} rows={4} placeholder={text.editPlaceholder} />
        <div className="input-meta"><span>{props.selectedNames.length ? text.editSelected({ names: props.selectedNames.join(text.listSeparator) }) : text.editNone}</span><span>{props.instruction.length}/4000</span></div>
        <button className="button primary" type="submit" disabled={!props.instruction.trim() || agentActive}>{text.editSubmit} <span aria-hidden="true">↗</span></button>
      </form>
    </> : <>
      <span className="eyebrow">{text.createEyebrow}</span><h2>{text.createHeading}</h2><p className="muted">{text.createHint}</p>
      <form onSubmit={event => { event.preventDefault(); props.onGenerate(); }}>
        <label htmlFor="prompt">{text.createLabel}</label>
        <textarea id="prompt" value={props.prompt} maxLength={4000} disabled={agentActive} onChange={event => props.onPrompt(event.target.value)} rows={5} placeholder={text.createPlaceholder} />
        <div className="input-meta"><span>{text.createMeta}</span><span>{props.prompt.length}/4000</span></div>
        <button className="button primary" type="submit" disabled={!props.prompt.trim() || agentActive || props.atLimit}>{text.createSubmit} <span aria-hidden="true">↗</span></button>
      </form>
      {props.atLimit && <p className="notice warning" data-testid="object-limit">{text.limit({ max: props.maxObjects })}</p>}
    </>}
    {props.error && <div className="notice warning" role="alert"><p>{props.error}</p><button className="text-button" disabled={agentActive} onClick={props.onRetry}>{props.retryKind === 'edit' ? text.retryEdit : text.retryGenerate}</button></div>}
    {props.clarify && <div className="notice clarify" data-testid="clarify"><strong>{text.clarifyTitle}</strong><p>{props.clarify}</p><span className="small-muted">{text.clarifyNext}</span></div>}
    {props.editSummary && <div className="notice success" data-testid="edit-summary"><strong>{text.changed({ changes: props.editSummary.changes })}</strong><p>{props.editSummary.explanation}</p></div>}
    {props.conflict && <div className="approximation" data-testid="edit-conflict"><h3>{text.conflictTitle}</h3><p>{text.conflictBody({ parts: props.conflict.partNames.join(text.listSeparator) })}</p>
      <button className="button primary" disabled={agentActive} onClick={props.onApplyConflict}>{text.conflictApply}</button>
      <button className="text-button" disabled={agentActive} onClick={props.onKeepConflict}>{text.conflictKeep}</button></div>}
    {props.pending && <div className="approximation"><h3>{text.approxTitle}</h3><p>{props.pending.explanation}</p><ul>{props.pending.assumptions.map((assumption, index) => <li key={index}>{assumption}</li>)}</ul>
      <button className="button primary" disabled={agentActive || props.atLimit} onClick={props.onAcceptPending}>{text.approxAccept}</button>
      <button className="text-button" disabled={agentActive} onClick={props.onCancelPending}>{text.approxCancel}</button></div>}
    <div className="service-status"><span className={`status-dot ${props.service?.configured ? 'connected' : 'unavailable'}`} /><div><strong>{props.service ? props.service.providerLabel : text.serviceOffline}</strong><span>{props.service?.configured ? props.service.model : props.service?.reason || text.serviceNotConfigured}</span></div><button className="text-button" onClick={props.onRecheck}>{text.serviceRecheck}</button></div>
  </section>;
}
