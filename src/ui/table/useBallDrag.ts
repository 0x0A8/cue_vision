import {
  useCallback,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import type { BallId, Vec2 } from '../../engine/index.ts';
import { clientToTable } from './coords.ts';

export interface DragState {
  readonly id: BallId;
  readonly pos: Vec2;
}

/**
 * Pointer-driven ball dragging on a TableSvg. While dragging, `drag` holds the live position
 * (render it instead of the stored one); on release `onDrop(id, pos)` commits it.
 */
export function useBallDrag(
  svgRef: RefObject<SVGSVGElement | null>,
  onDrop: (id: BallId, pos: Vec2) => void,
): {
  drag: DragState | null;
  onBallPointerDown: (id: BallId, e: ReactPointerEvent<SVGElement>) => void;
} {
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);

  const onBallPointerDown = useCallback(
    (id: BallId, e: ReactPointerEvent<SVGElement>) => {
      const svg = svgRef.current;
      if (svg === null) return;
      e.preventDefault();
      const target = e.currentTarget;
      target.setPointerCapture(e.pointerId);
      const start = clientToTable(svg, e.clientX, e.clientY);
      if (start === null) return;
      dragRef.current = { id, pos: start };
      setDrag(dragRef.current);
      const move = (ev: PointerEvent): void => {
        const p = clientToTable(svg, ev.clientX, ev.clientY);
        if (p === null || dragRef.current === null) return;
        dragRef.current = { id, pos: p };
        setDrag(dragRef.current);
      };
      const up = (): void => {
        target.removeEventListener('pointermove', move);
        target.removeEventListener('pointerup', up);
        target.removeEventListener('pointercancel', up);
        const last = dragRef.current;
        dragRef.current = null;
        setDrag(null);
        if (last !== null) onDrop(last.id, last.pos);
      };
      target.addEventListener('pointermove', move);
      target.addEventListener('pointerup', up);
      target.addEventListener('pointercancel', up);
    },
    [svgRef, onDrop],
  );

  return { drag, onBallPointerDown };
}
