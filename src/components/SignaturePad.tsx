import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './ui/Icon';

export interface SignatureInk {
  pngBytes: Uint8Array;
  dataUrl: string;
  width: number;
  height: number;
}

interface SignaturePadProps {
  onChange: (ink: SignatureInk | null) => void;
  testId: string;
}

interface Point {
  x: number;
  y: number;
}

const INK = '#0B0D12';
const LINE_WIDTH = 2.6;
const EXPORT_SCALE = 3;

/** Smooth finger/stylus signature capture with transparent PNG export. */
export function SignaturePad({ onChange, testId }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokes = useRef<Point[][]>([]);
  const active = useRef(false);
  const [hasInk, setHasInk] = useState(false);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const ratio = window.devicePixelRatio || 1;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, canvas.width / ratio, canvas.height / ratio);
    context.strokeStyle = INK;
    context.lineWidth = LINE_WIDTH;
    context.lineCap = 'round';
    context.lineJoin = 'round';

    for (const stroke of strokes.current) {
      if (stroke.length === 0) continue;
      const [first, ...rest] = stroke;
      if (!first) continue;
      context.beginPath();
      context.moveTo(first.x, first.y);
      for (let index = 0; index < rest.length; index += 1) {
        const point = rest[index];
        const previous = stroke[index];
        if (!point || !previous) continue;
        const midX = (previous.x + point.x) / 2;
        const midY = (previous.y + point.y) / 2;
        context.quadraticCurveTo(previous.x, previous.y, midX, midY);
      }
      context.stroke();
    }
  }, []);

  const resize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(rect.width * ratio));
    canvas.height = Math.max(1, Math.round(rect.height * ratio));
    paint();
  }, [paint]);

  useEffect(() => {
    resize();
    const observer = new ResizeObserver(() => resize());
    if (canvasRef.current) observer.observe(canvasRef.current);
    return () => observer.disconnect();
  }, [resize]);

  const exportInk = useCallback(() => {
    const all = strokes.current.flat();
    if (all.length < 2) {
      onChange(null);
      return;
    }
    const minX = Math.min(...all.map((point) => point.x));
    const maxX = Math.max(...all.map((point) => point.x));
    const minY = Math.min(...all.map((point) => point.y));
    const maxY = Math.max(...all.map((point) => point.y));
    const padding = 12;
    const width = Math.max(8, maxX - minX + padding * 2);
    const height = Math.max(8, maxY - minY + padding * 2);

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * EXPORT_SCALE);
    canvas.height = Math.round(height * EXPORT_SCALE);
    const context = canvas.getContext('2d');
    if (!context) return;
    context.scale(EXPORT_SCALE, EXPORT_SCALE);
    context.translate(padding - minX, padding - minY);
    context.strokeStyle = INK;
    context.lineWidth = LINE_WIDTH;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    for (const stroke of strokes.current) {
      const [first, ...rest] = stroke;
      if (!first) continue;
      context.beginPath();
      context.moveTo(first.x, first.y);
      for (const point of rest) context.lineTo(point.x, point.y);
      context.stroke();
    }

    const dataUrl = canvas.toDataURL('image/png');
    const base64 = dataUrl.split(',')[1] ?? '';
    if (base64.length === 0) return;
    const binary = atob(base64);
    const pngBytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) pngBytes[index] = binary.charCodeAt(index);
    onChange({ pngBytes, dataUrl, width: canvas.width, height: canvas.height });
  }, [onChange]);

  const pointFromEvent = (event: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const clear = () => {
    strokes.current = [];
    setHasInk(false);
    paint();
    onChange(null);
  };

  const undo = () => {
    strokes.current = strokes.current.slice(0, -1);
    setHasInk(strokes.current.length > 0);
    paint();
    if (strokes.current.length === 0) {
      onChange(null);
    } else {
      exportInk();
    }
  };

  return (
    <div>
      <div className="relative overflow-hidden rounded-2xl border border-line bg-white">
        <canvas
          ref={canvasRef}
          data-testid={testId}
          aria-label="Signature drawing area. Draw with a finger or stylus."
          className="h-[150px] w-full touch-none"
          onPointerDown={(event) => {
            // Older WebViews throw here for a pointer id they do not own; losing capture only means a
            // stray stroke when the finger leaves the pad, which must not kill the whole gesture.
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
              /* no capture available; the stroke still records */
            }
            active.current = true;
            strokes.current.push([pointFromEvent(event)]);
            paint();
          }}
          onPointerMove={(event) => {
            if (!active.current) return;
            const stroke = strokes.current[strokes.current.length - 1];
            if (!stroke) return;
            stroke.push(pointFromEvent(event));
            paint();
          }}
          onPointerUp={() => {
            if (!active.current) return;
            active.current = false;
            setHasInk(strokes.current.some((stroke) => stroke.length > 1));
            exportInk();
          }}
          onPointerLeave={() => {
            if (active.current) {
              active.current = false;
              setHasInk(strokes.current.some((stroke) => stroke.length > 1));
              exportInk();
            }
          }}
        />
        {!hasInk ? (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[12px] font-medium text-[#94A3B8]">
            Sign here with your finger
          </span>
        ) : null}
        <span className="pointer-events-none absolute inset-x-6 bottom-8 h-px bg-[#CBD5E1]" aria-hidden="true" />
      </div>
      <div className="mt-2 flex items-center justify-between">
        <p className="text-[10.5px] text-muted">Draw with a finger or stylus · exported as transparent PNG</p>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={undo}
            disabled={!hasInk}
            aria-label="Undo last stroke"
            data-testid={`${testId}-undo`}
            className="flex h-12 w-12 items-center justify-center rounded-lg text-muted disabled:opacity-40"
          >
            <Icon name="undo" size={15} />
          </button>
          <button
            type="button"
            onClick={clear}
            disabled={!hasInk}
            aria-label="Clear signature"
            data-testid={`${testId}-clear`}
            className="flex h-12 w-12 items-center justify-center rounded-lg text-muted disabled:opacity-40"
          >
            <Icon name="trash" size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
