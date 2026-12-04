import { useState } from 'react';
import { unknownToolLabel } from '../../shared/agent';
import { DOCK_TEXT } from '../i18n/workbench-text';
import { AGENT_UI } from '../i18n/agent';
import { useLang } from '../i18n/LanguageProvider';
import { resultText } from './labels';
import type { AgentRun } from './useAgentRun';

/**
 * The agent conversation panel: one instruction box, the live progress log, the
 * final reply, and cancel. The parent owns the run (`useAgentRun`) so it can also
 * read `agent.active` to disable manual controls while a run is going.
 *
 * Collapsed (the bar at the bottom left) it shows the instruction form, the status line and the blocked note; expanded it also
 * shows the heading, the intro, the sent instruction, the progress log, the reply and the error (workbench-ui requirement 20).
 * `onToggle` is the small button in the corner; the HUD's 代理 toggle does the same.
 */
export function AgentPanel({ agent, disabled = false, expanded = true, onToggle }: { agent: AgentRun; disabled?: boolean; expanded?: boolean; onToggle?: () => void }) {
  const { lang } = useLang();
  const dock = DOCK_TEXT[lang];
  const text = AGENT_UI[lang];
  const [draft, setDraft] = useState('');
  const running = agent.status === 'running';
  const blocked = disabled && !running;
  const submit = () => {
    const value = draft.trim();
    if (!value || running || disabled) return;
    setDraft('');
    void agent.run(value);
  };
  return <section className={`panel agent-panel ${expanded ? 'expanded' : 'collapsed'}`} aria-label={text.region} data-testid="agent-panel" data-expanded={expanded}>
    {onToggle && <button type="button" className="icon-button agent-toggle" aria-expanded={expanded} aria-controls="agent-details" aria-label={expanded ? dock.agentCollapse : dock.agentExpand} onClick={onToggle}><span aria-hidden="true">{expanded ? '▾' : '▴'}</span></button>}
    {expanded && <><span className="eyebrow">AGENT</span><h2>{text.heading}</h2>
      <p className="muted">{text.intro}</p></>}
    <form onSubmit={event => { event.preventDefault(); submit(); }}>
      <label htmlFor="agent-instruction">{text.instructionLabel}</label>
      <textarea id="agent-instruction" value={draft} maxLength={4000} rows={expanded ? 3 : 2} disabled={running}
        onChange={event => setDraft(event.target.value)}
        placeholder={text.placeholder} />
      <div className="input-meta"><span>{text.inputHint}</span><span>{draft.length}/4000</span></div>
      <div className="button-group">
        <button className="button primary" type="submit" disabled={running || disabled || !draft.trim()}>{text.run} <span aria-hidden="true">↗</span></button>
        {running && <button className="button ghost" type="button" onClick={agent.cancel}>{text.cancel}</button>}
      </div>
    </form>
    <div className="generation-status" aria-live="polite" role="status">
      <span className={`status-dot ${running ? 'pulsing' : ''}`} /><span>{text.status[agent.status]}</span>
    </div>
    {agent.cleared && <p className="small-muted" data-testid="agent-cleared">{text.cleared}</p>}
    {blocked && <p className="small-muted" data-testid="agent-blocked">{text.blocked}</p>}
    {expanded && <div id="agent-details">
      {agent.instruction && agent.status !== 'idle' && <p className="agent-sent"><span>{text.sentLabel}</span>{agent.instruction}</p>}
      {agent.log.length > 0 && <ol className="agent-log" aria-label={text.logLabel} data-testid="agent-log">
        {agent.log.map(entry => <li key={entry.id} className={`agent-log-item ${entry.kind} ${entry.ok === false ? 'failed' : ''}`}>
          {(entry.label ?? (entry.kind === 'result' ? unknownToolLabel(lang) : null)) && <strong>{entry.label ?? unknownToolLabel(lang)}</strong>}
          {entry.kind === 'result' && <span className="agent-result-state">{entry.ok ? text.resultDone : text.resultFailed}</span>}
          <span>{entry.kind === 'tool' ? text.inProgress : entry.kind === 'result' ? resultText(entry, lang) : entry.text}</span>
        </li>)}
      </ol>}
      {agent.reply && <div className="notice success" data-testid="agent-reply"><strong>{text.replyLabel}</strong><p>{agent.reply}</p></div>}
      {agent.error && <div className="notice warning" role="alert" data-testid="agent-error"><p>{agent.error}</p></div>}
    </div>}
  </section>;
}
