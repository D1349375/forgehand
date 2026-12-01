import type { MouseEvent } from 'react';
import type { Lang } from '../../shared/i18n/lang';
import type { Part } from '../../shared/model';
import { PART_LIST_TEXT } from '../i18n/workbench-text';

interface Props {
  lang: Lang;
  parts: readonly Part[];
  selectedIds: readonly string[];
  agentActive: boolean;
  onPick: (partId: string, additive: boolean) => void;
}

/**
 * Today's part list, moved unchanged into the bottom zone (design 5.8). Task 4 replaces it with the parts tray; until then the
 * list keeps its name 零件清單 and its buttons, so every test that uses them still works.
 */
export function PartList({ lang, parts, selectedIds, agentActive, onPick }: Props) {
  const text = PART_LIST_TEXT[lang];
  const nameOf = (id: string) => parts.find(part => part.id === id)?.name ?? id;
  return <section className="parts-tray" aria-label={text.region}>
    <ul className="part-picker" aria-label={text.list}>{parts.map(part => <li key={part.id}>
      <button type="button" aria-pressed={selectedIds.includes(part.id)} disabled={agentActive} className={selectedIds.includes(part.id) ? 'selected' : ''}
        onClick={(event: MouseEvent<HTMLButtonElement>) => onPick(part.id, event.shiftKey)}>
        <span className="color-chip" style={{ background: part.color }} /><span>{part.name}<small>{part.id}{part.parentId ? text.partOf({ name: nameOf(part.parentId) }) : ''}</small></span></button></li>)}</ul>
  </section>;
}
