import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Annotation, AnnotationTool, HighlightAnnotation, InkAnnotation } from '@/engine/annotate';

/**
 * Markup overlay for one page.
 *
 * Geometry is normalised 0..1 with origin top-left, because that is exactly what pointer events
 * give us here and exactly what the engine converts back to PDF user space. The layer sits on top
 * of the page bitmap and only listens while annotate mode is on, so scrolling is never stolen by
 * an accidental scribble.
 */

export interface AnnotationLayerProps {
  pageIndex: number;
  annotations: Annotation[];
  tool: AnnotationTool;
  active: boolean;
  onAdd: (annotation: Annotation) => void;
}

const MIN_SIZE = 0.004;

export function AnnotationLayer({ pageIndex, annotations, tool, active, onAdd }: AnnotationLayerProps) {
  // This layer only ever draws shapes; text notes come from the selection layer.
  const [draft, setDraft] = useState<HighlightAnnotation | InkAnnotation | null>(null);
  const drawing = useRef(false);
  const surface = useRef<HTMLDivElement | null>(null);

  const normalise = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = surface.current?.getBoundingClientRect();
    // A zero-sized box means the page is not painted yet: never invent geometry from it.
    const width = rect && rect.width > 0 ? rect.width : 1;
    const height = rect && rect.height > 0 ? rect.height : 1;
    return {
      x: Math.min(1, Math.max(0, (event.clientX - (rect?.left ?? 0)) / width)),
      y: Math.min(1, Math.max(0, (event.clientY - (rect?.top ?? 0)) / height)),
    };
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    // Text notes are produced by the selection layer, never by a freehand drag.
    if (!active || tool === 'note') return;
    const box = surface.current?.getBoundingClientRect();
    if (!box || box.width < 8 || box.height < 8) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drawing.current = true;
    const point = normalise(event);
    setDraft(
      tool === 'highlight'
        ? { kind: 'highlight', pageIndex, x: point.x, y: point.y, width: 0, height: 0 }
        : { kind: 'ink', pageIndex, points: [point] },
    );
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!active || !drawing.current || !draft) return;
    const point = normalise(event);
    if (draft.kind === 'highlight') {
      setDraft({ ...draft, width: point.x - draft.x, height: point.y - draft.y });
    } else {
      setDraft({ ...draft, points: [...draft.points, point] });
    }
  };

  const finish = () => {
    if (!active || !drawing.current) return;
    drawing.current = false;
    const finished = draft;
    setDraft(null);
    if (!finished) return;
    if (finished.kind === 'highlight') {
      if (Math.abs(finished.width) < MIN_SIZE || Math.abs(finished.height) < MIN_SIZE) return;
    } else if (finished.points.length < 2) {
      return;
    }
    onAdd(finished);
  };

  const pageMarks = annotations.filter((annotation) => annotation.pageIndex === pageIndex);
  const shown = draft ? [...pageMarks, draft] : pageMarks;

  return (
    <div
      ref={surface}
      data-testid={`annotate-layer-${pageIndex}`}
      data-active={active ? 'true' : 'false'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      className={`absolute inset-0 ${active ? 'cursor-crosshair touch-none' : 'pointer-events-none'}`}
      style={{ touchAction: active ? 'none' : undefined }}
    >
      {shown.map((annotation, index) =>
        annotation.kind === 'note' ? null : annotation.kind === 'highlight' ? (
          <div
            key={`h-${index}`}
            data-testid={`annotate-mark-${pageIndex}-${index}`}
            className="absolute rounded-[2px]"
            style={{
              left: `${Math.min(annotation.x, annotation.x + annotation.width) * 100}%`,
              top: `${Math.min(annotation.y, annotation.y + annotation.height) * 100}%`,
              width: `${Math.abs(annotation.width) * 100}%`,
              height: `${Math.abs(annotation.height) * 100}%`,
              background: 'rgba(255, 214, 41, 0.42)',
              boxShadow: 'inset 0 0 0 1px rgba(214, 158, 0, 0.45)',
            }}
          />
        ) : (
          <svg
            key={`i-${index}`}
            data-testid={`annotate-mark-${pageIndex}-${index}`}
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <polyline
              points={annotation.points.map((point) => `${point.x * 1000},${point.y * 1000}`).join(' ')}
              fill="none"
              stroke="#1f2937"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        ),
      )}
    </div>
  );
}
