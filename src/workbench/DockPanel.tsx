import { useEffect, useRef, type ReactNode } from 'react';
import type { PanelId } from './panels';

interface Props {
  id: PanelId;
  title: string;
  closeLabel: string;
  /** Set by a press on the panel's toggle: the heading takes the focus once, when the panel appears (R16). */
  focusOnOpen?: boolean;
  /** Called after the focus was moved, so the request is used up. */
  onFocused?: () => void;
  onClose: () => void;
  /** The panel brings its own heading (an `h2`); otherwise the dock draws one from `title`. */
  ownHeading?: boolean;
  /** The panel floats above the tray instead of stacking in the right dock (手勢除錯). */
  floating?: boolean;
  /** Hidden but still mounted while closed, for a panel whose content must keep running (the fit session). */
  keepMounted?: boolean;
  open?: boolean;
  /** Scroll the panel into view in its dock when it appears by itself (R19). */
  scrollIntoView?: boolean;
  children: ReactNode;
}

/**
 * One panel region of the dock: the region role and name, the close button and the focus rules (requirements 15, 16, 19).
 * Mounting never moves the focus unless `focusOnOpen` is set. The close button, like Esc, is handled by `App`, which also
 * returns the focus to the toggle.
 */
export function DockPanel({ id, title, closeLabel, focusOnOpen = false, onFocused, onClose, ownHeading = true, floating = false, keepMounted = false, open = true, scrollIntoView = true, children }: Props) {
  const root = useRef<HTMLElement>(null);
  const focused = useRef(onFocused);
  focused.current = onFocused;
  useEffect(() => {
    if (!open) return;
    const element = root.current;
    if (!element) return;
    if (scrollIntoView) element.scrollIntoView?.({ block: 'nearest' });
    if (!focusOnOpen) return;
    const heading = element.querySelector<HTMLElement>('h2');
    if (heading) { heading.tabIndex = -1; heading.focus(); }
    focused.current?.();
  }, [open, focusOnOpen, scrollIntoView]);
  return <section ref={root} id={`panel-${id}`} role="region" aria-label={title} data-panel={id} hidden={keepMounted && !open ? true : undefined}
    className={`dock-panel ${floating ? 'dock-floating' : ''}`}>
    <button type="button" className="dock-close" aria-label={closeLabel} onClick={onClose}><span aria-hidden="true">×</span></button>
    {!ownHeading && <h2 className="dock-title" tabIndex={-1}>{title}</h2>}
    {children}
  </section>;
}
