import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { boxAt, selectBetween, type TextBox, type TextSelection } from '@/engine/textBoxes';

/**
 * Drag-to-select text over a rendered page.
 *
 * Selection works on pdf.js text runs, so the reader never needs a DOM text layer: the pointer is
 * mapped into normalised page space, the nearest run is picked, and everything between the anchor
 * and the focus is selected in reading order. That makes a phone drag predictable (it always snaps
 * to whole runs) and keeps the maths in `engine/textBoxes`, where it is unit-tested.
 */

export interface TextSelectionLayerProps {
  pageIndex: number;
  boxes: TextBox[];
  active: boolean;
  onSelect: (selection: TextSelection) => void;
  /** Existing notes on this page, drawn as numbered pins. */
  pins?: { x: number; y: number; label: string; onPress: () => void }[];
  testId?: string;
}

export function TextSelectionLayer({ pageIndex, boxes, active, onSelect, pins = [], testId }: TextSelectionLayerProps) {
  const surface = useRef<HTMLDivElement | null>(null);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null);

  const live = useMemo(
    () => (anchor !== null && focus !== null ? selectBetween(boxes, anchor, focus) : null),
    [boxes, anchor, focus],
  );

  const toPagePoint = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = surface.current?.getBoundingClientRect();
    const width = rect && rect.width > 0 ? rect.width : 1;
    const height = rect && rect.height > 0 ? rect.height : 1;
    return {
      x: Math.min(1, Math.max(0, (event.clientX - (rect?.left ?? 0)) / width)),
      y: Math.min(1, Math.max(0, (event.clientY - (rect?.top ?? 0)) / height)),
    };
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!active) return;
    const index = boxAt(boxes, toPagePoint(event));
    if (index === null) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setAnchor(index);
    setFocus(index);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!active || anchor === null) return;
    const index = boxAt(boxes, toPagePoint(event));
    if (index !== null) setFocus(index);
  };

  const finish = () => {
    if (!active) return;
    if (anchor !== null && focus !== null) {
      const selection = selectBetween(boxes, anchor, focus);
      if (selection && selection.quote.length > 0) onSelect(selection);
    }
    setAnchor(null);
    setFocus(null);
  };

  const cancel = () => {
    setAnchor(null);
    setFocus(null);
  };

  return (
    <div
      ref={surface}
      data-testid={testId ?? `reader-text-layer-${pageIndex}`}
      data-active={active ? 'true' : 'false'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={cancel}
      className={`absolute inset-0 ${active ? 'cursor-text touch-none' : 'pointer-events-none'}`}
      style={{ touchAction: active ? 'none' : undefined }}
    >
      {live
        ? live.indexes.map((index) => {
            const box = boxes[index];
            if (!box) return null;
            return (
              <span
                key={`sel-${index}`}
                data-testid={`reader-selection-box-${index}`}
                className="absolute rounded-[2px] bg-accent/35"
                style={{
                  left: `${box.x * 100}%`,
                  top: `${box.y * 100}%`,
                  width: `${box.width * 100}%`,
                  height: `${box.height * 100}%`,
                }}
              />
            );
          })
        : null}

      {pins.map((pin, index) => (
        <button
          key={`pin-${index}`}
          type="button"
          onClick={pin.onPress}
          aria-label={pin.label}
          data-testid={`reader-note-pin-${index}`}
          // 48 px hit area (Android guidance) with a 16 px dot drawn inside it.
          className="absolute flex h-12 w-12 items-center justify-center rounded-full"
          style={{ left: `calc(${pin.x * 100}% - 24px)`, top: `calc(${pin.y * 100}% - 24px)` }}
        >
          <span className="flex h-4 w-4 items-center justify-center rounded-full border border-white bg-accent text-[9px] font-bold text-white shadow">
            {index + 1}
          </span>
        </button>
      ))}
    </div>
  );
}
