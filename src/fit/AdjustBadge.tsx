import { forwardRef, useImperativeHandle, useRef } from 'react';
import type { AdjustBadgeHandle } from './useWearing';

/**
 * The badge next to the worn object while a hand adjusts it (R40): 「調整位置 +12 mm」, 「調整傾斜 8°」 or 「轉動 30°」. It sits in the
 * overlay layer of the viewport (R81) and is written to directly from the tracking callback, so no tracking frame causes a React render.
 */
export const AdjustBadge = forwardRef<AdjustBadgeHandle>(function AdjustBadge(_props, ref) {
  const element = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => ({
    show(text, clientX, clientY) {
      const badge = element.current;
      const parent = badge?.parentElement;
      if (!badge || !parent) return;
      const box = parent.getBoundingClientRect();
      if (badge.textContent !== text) badge.textContent = text;
      badge.style.transform = `translate(${Math.round(clientX - box.left + 14)}px, ${Math.round(clientY - box.top - 30)}px)`;
      badge.hidden = false;
    },
    hide() {
      if (element.current) element.current.hidden = true;
    },
  }), []);
  return <div ref={element} className="fit-adjust-badge" data-testid="fit-adjust-badge" hidden />;
});
