import type { ReactNode } from 'react';
import type { Lang } from '../../shared/i18n/lang';
import type { Part } from '../../shared/model';
import { HUD_TEXT } from '../i18n/workbench-text';

/** The source line of an object: demo data, or the provider that made it, and whether it was edited since (requirement 6). */
export function sourceLabelOf(lang: Lang, object: { source: string; edited: boolean }, providerLabel: (source: string) => string): string {
  const text = HUD_TEXT[lang].caption;
  const base = object.source === 'demo' ? text.demoSource : text.generated({ provider: providerLabel(object.source) });
  return object.edited ? base + text.edited : base;
}

interface Props {
  lang: Lang;
  sourceLabel: string;
  name: string;
  partCount: number;
  selectedParts: readonly Part[];
  objectCount: number;
  /** The slot `design-fidelity` fills with the W×D×H readout and the 概念尺寸 badge. */
  extras?: ReactNode;
  /** A moment of tone next to the name (decision 11). */
  tone?: ReactNode;
}

/** The caption of the active object, in the HUD's first row. */
export function ObjectCaption({ lang, sourceLabel, name, partCount, selectedParts, objectCount, extras, tone }: Props) {
  const text = HUD_TEXT[lang].caption;
  const selection = selectedParts.length === 1 ? text.selectedOne({ name: selectedParts[0]!.name })
    : selectedParts.length > 1 ? text.selectedMany({ n: selectedParts.length }) : '';
  return <div className="object-caption">
    <span className="eyebrow">{sourceLabel}</span>
    <h2 data-testid="model-name">{name}</h2>{tone}
    <span className="object-caption-info">{text.parts({ n: partCount })}{selection}{objectCount > 1 ? text.objects({ n: objectCount }) : ''}</span>
    {extras}
  </div>;
}
