'use client';

import { useLayoutEffect, useRef, type ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { at } from '@/shared/values';

const TRACK = 4;

export function CardFlow({ children, className, ...props }: ComponentProps<'div'>) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    const cards = Array.from(grid.children).filter(card => card instanceof HTMLElement);

    function layout() {
      if (!grid || grid.clientWidth === 0) return;
      const styles = getComputedStyle(grid);
      const columns = Math.min(Number(styles.getPropertyValue('--card-columns')), cards.length);
      if (columns <= 1) {
        delete grid.dataset.packed;
        for (const card of cards) {
          card.style.removeProperty('grid-column');
          card.style.removeProperty('grid-row');
        }
        return;
      }

      // 依 DOM 顺序放进最短列，不搬动节点或重置焦点。 Pack in DOM order without moving nodes or resetting focus.
      const heights = Array<number>(columns).fill(0);
      const spans = cards.map(card => Math.max(1, Math.ceil(card.getBoundingClientRect().height / TRACK)));
      const gap = Math.ceil(Number.parseFloat(styles.columnGap) / TRACK);
      grid.dataset.packed = '';
      cards.forEach((card, index) => {
        const column = heights.indexOf(Math.min(...heights));
        const span = at(spans, index);
        const row = at(heights, column);
        card.style.gridColumn = String(column + 1);
        card.style.gridRow = `${row + 1} / span ${span}`;
        heights[column] = row + span + gap;
      });
    }

    layout();
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(layout);
    });
    observer.observe(grid, { box: 'border-box' });
    for (const card of cards) observer.observe(card, { box: 'border-box' });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [children]);

  return <div className="card-flow-frame"><div ref={ref} className={cn('card-flow', className)} {...props}>{children}</div></div>;
}
