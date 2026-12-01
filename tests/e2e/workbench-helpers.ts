import { expect, type Page } from '@playwright/test';

/**
 * Opens a panel of the full-screen workbench by its toggle in the HUD (named by the panel title) unless it is already open.
 * Returns once the toggle says so.
 */
export async function openPanel(page: Page, title: string): Promise<void> {
  const toggle = page.getByRole('button', { name: title, exact: true });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

/** Closes a panel through its toggle unless it is already closed. */
export async function closePanelByToggle(page: Page, title: string): Promise<void> {
  const toggle = page.getByRole('button', { name: title, exact: true });
  if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
}

/**
 * A point in the free area (client pixels) where a mouse click reaches the 3D canvas and the scene's `hitTest` finds nothing.
 * It scans the window on a grid: the element at the point must be the canvas, so a dock, the HUD or the tray never covers it.
 */
export async function freeEmptyPoint(page: Page): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="scene-canvas"]');
    const scene = window.__forgehandScene;
    if (!canvas || !scene) return null;
    for (let fy = 0.2; fy <= 0.85; fy += 0.05) {
      for (let fx = 0.9; fx >= 0.1; fx -= 0.05) {
        const x = Math.round(window.innerWidth * fx);
        const y = Math.round(window.innerHeight * fy);
        if (document.elementFromPoint(x, y) === canvas && scene.hitTest({ x, y }) === null) return { x, y };
      }
    }
    return null;
  });
  expect(point, 'a free empty point on the canvas').not.toBeNull();
  return point!;
}
