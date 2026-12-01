import { useEffect, useSyncExternalStore } from 'react';

/** The narrow layout starts at this width and below (requirement 9). */
export const NARROW_QUERY = '(max-width: 800px)';

function subscribeNarrow(notify: () => void): () => void {
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
}

/** True while the window is 800 px wide or less: the docks become one bottom sheet. */
export function useNarrow(): boolean {
  return useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW_QUERY).matches, () => false);
}

/**
 * Keeps the CSS variable `--hud-h` at the HUD's real height (its second row wraps on narrow windows), so the docks start right
 * below it. The page does not render for this: the variable is written straight to the root element.
 */
export function useHudHeight(): void {
  useEffect(() => {
    const hud = document.querySelector<HTMLElement>('.hud');
    if (!hud) return;
    const write = () => document.documentElement.style.setProperty('--hud-h', `${Math.ceil(hud.getBoundingClientRect().height)}px`);
    write();
    const observer = new ResizeObserver(write);
    observer.observe(hud);
    return () => observer.disconnect();
  }, []);
}
