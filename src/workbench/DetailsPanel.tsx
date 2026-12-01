import type { ReactNode } from 'react';
import type { Lang } from '../../shared/i18n/lang';
import type { ModelSpec } from '../../shared/model';
import { DETAILS_TEXT } from '../i18n/workbench-text';

export interface DetailsPanelProps {
  lang: Lang;
  /** The active object's model and where it came from, or null for an empty workspace. */
  model: ModelSpec | null;
  sourceLabel: string;
  providerModel: string;
  /** Milliseconds from sending to the first draw, or null. */
  timing: number | null;
  /** The slot `design-fidelity` fills with its fit checks (requirement 11). */
  checks?: ReactNode;
}

/** The 詳細資料 panel: today's 模型與假設, moved, with the privacy line. */
export function DetailsPanel({ lang, model, sourceLabel, providerModel, timing, checks }: DetailsPanelProps) {
  const text = DETAILS_TEXT[lang];
  return <section className="panel details-panel">
    <div className="panel-heading"><span className="eyebrow">{text.eyebrow}</span><span className="tag">{text.tag}</span></div>
    <h2>{text.heading}</h2>
    {model ? <>
      <p className="model-summary">{model.summary}</p>
      <dl className="model-meta">
        <div><dt>{text.source}</dt><dd>{sourceLabel}</dd></div>
        <div><dt>{text.providerModel}</dt><dd>{providerModel}</dd></div>
        <div><dt>{text.version}</dt><dd>{model.schemaVersion} / {text.units}</dd></div>
        {timing !== null && <div><dt>{text.timing}</dt><dd>{text.seconds({ s: (timing / 1000).toFixed(2) })}</dd></div>}
      </dl>
      {timing !== null && <p className="small-muted">{text.timingNote}</p>}
      <h3>{text.assumptions}</h3>
      <ul className="assumptions">{model.assumptions.length ? model.assumptions.map((assumption, index) => <li key={index}>{assumption}</li>) : <li>{text.noAssumptions}</li>}</ul>
      {checks}
      <details><summary>{text.partsSummary({ n: model.parts.length })}</summary><ul className="parts-list">{model.parts.map(part => <li key={part.id}><span className="color-chip" style={{ background: part.color }} /><span>{part.name}<small>{part.id} · {part.role === 'interior' ? text.interior : text.exterior}<br />{[part.dimensions.x, part.dimensions.y, part.dimensions.z].map(value => Number((value * 1000).toFixed(2))).join(' × ')} mm</small></span></li>)}</ul></details>
    </> : <p className="empty-details">{text.empty1}<br />{text.empty2}</p>}
    <p className="small-muted details-privacy">{text.privacy}</p>
  </section>;
}
