import critterSvg from './critter/critter.svg?raw';
import './critter.css';
import type { CritterState } from './critter-state';

/**
 * The mascot (workbench-ui decision 15): a small armoured character at the window's bottom right, decorative only. It has no text and
 * takes no pointer. Its pose is the `data-critter-state` attribute, and the poses are in `critter.css`. The art is drawn with Codex
 * (see `critter/critter.svg`); its ids carry a `critter-` prefix so they cannot clash with the page.
 */
export function Critter({ state }: { state: CritterState }) {
  return <div className="critter" data-critter-state={state} aria-hidden="true" dangerouslySetInnerHTML={{ __html: critterSvg }} />;
}
