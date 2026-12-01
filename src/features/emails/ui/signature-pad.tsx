import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from "react";
import { SIGNATURE_EXPORT_MAX_WIDTH } from "../../../../convex/emailSignature.lib";
import { cn } from "@/lib/utils";

type Point = { x: number; y: number };
type Stroke = Point[];

export type ExportedSignature = { blob: Blob; width: number; height: number };

export type SignaturePadHandle = {
  clear: () => void;
  undo: () => void;
  isEmpty: () => boolean;
  /** Cropped, transparent PNG of the drawing, or null when nothing has been drawn. */
  exportSignature: () => Promise<ExportedSignature | null>;
};

// Dark ink on a white pad in both themes, so the exported PNG reads well on white emails.
const INK_COLOR = "#111827";
const LINE_WIDTH = 2.5;
const EXPORT_PADDING = 8;
// Exports render at up to 2x the drawn size for sharp display at half size in emails.
const EXPORT_MAX_SCALE = 2;
const PAD_HEIGHT = 180;

function traceStroke(context: CanvasRenderingContext2D, stroke: Stroke) {
  const [first] = stroke;
  if (!first) return;
  context.beginPath();
  if (stroke.length === 1) {
    context.arc(first.x, first.y, LINE_WIDTH / 2, 0, Math.PI * 2);
    context.fill();
    return;
  }
  context.moveTo(first.x, first.y);
  // Quadratic smoothing: curve through each point towards the midpoint of the next segment.
  for (let index = 1; index < stroke.length - 1; index += 1) {
    const point = stroke[index];
    const next = stroke[index + 1];
    context.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2);
  }
  const last = stroke[stroke.length - 1];
  context.lineTo(last.x, last.y);
  context.stroke();
}

function paintStrokes(context: CanvasRenderingContext2D, strokes: Stroke[], lineWidth: number) {
  context.strokeStyle = INK_COLOR;
  context.fillStyle = INK_COLOR;
  context.lineWidth = lineWidth;
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const stroke of strokes) traceStroke(context, stroke);
}

function strokeBounds(strokes: Stroke[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const stroke of strokes) {
    for (const point of stroke) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  if (!Number.isFinite(minX)) return null;
  const inset = LINE_WIDTH / 2 + EXPORT_PADDING;
  return {
    x: minX - inset,
    y: minY - inset,
    width: maxX - minX + inset * 2,
    height: maxY - minY + inset * 2,
  };
}

export function SignaturePad({
  ref,
  className,
  onChange,
  disabled = false,
}: {
  ref?: Ref<SignaturePadHandle>;
  className?: string;
  /** Called with whether the pad has any strokes after every change. */
  onChange?: (hasStrokes: boolean) => void;
  disabled?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const activePointerRef = useRef<number | null>(null);
  const frameRef = useRef<number | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const redraw = useCallback(() => {
    frameRef.current = null;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const ratio = window.devicePixelRatio || 1;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    paintStrokes(context, strokesRef.current, LINE_WIDTH);
  }, []);

  const scheduleRedraw = useCallback(() => {
    if (frameRef.current === null) frameRef.current = requestAnimationFrame(redraw);
  }, [redraw]);

  const notify = useCallback(() => {
    onChangeRef.current?.(strokesRef.current.length > 0);
  }, []);

  // Keep the backing store matched to the rendered size and device pixel ratio.
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      const width = container.clientWidth;
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.round(PAD_HEIGHT * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${PAD_HEIGHT}px`;
      redraw();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    return () => {
      observer.disconnect();
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, [redraw]);

  useImperativeHandle(
    ref,
    () => ({
      clear() {
        strokesRef.current = [];
        activeStrokeRef.current = null;
        scheduleRedraw();
        notify();
      },
      undo() {
        strokesRef.current = strokesRef.current.slice(0, -1);
        scheduleRedraw();
        notify();
      },
      isEmpty: () => strokesRef.current.length === 0,
      async exportSignature() {
        const bounds = strokeBounds(strokesRef.current);
        if (!bounds) return null;
        const scale = Math.min(
          EXPORT_MAX_SCALE,
          SIGNATURE_EXPORT_MAX_WIDTH / bounds.width,
          SIGNATURE_EXPORT_MAX_WIDTH / bounds.height,
        );
        const width = Math.max(1, Math.round(bounds.width * scale));
        const height = Math.max(1, Math.round(bounds.height * scale));
        const output = document.createElement("canvas");
        output.width = width;
        output.height = height;
        const context = output.getContext("2d");
        if (!context) return null;
        // Transparent background: only the ink is painted.
        context.setTransform(scale, 0, 0, scale, -bounds.x * scale, -bounds.y * scale);
        paintStrokes(context, strokesRef.current, LINE_WIDTH);
        const blob = await new Promise<Blob | null>((resolve) =>
          output.toBlob(resolve, "image/png"),
        );
        return blob ? { blob, width, height } : null;
      },
    }),
    [notify, scheduleRedraw],
  );

  function pointFrom(event: { clientX: number; clientY: number }): Point {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (disabled || activePointerRef.current !== null) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    activePointerRef.current = event.pointerId;
    const stroke: Stroke = [pointFrom(event)];
    activeStrokeRef.current = stroke;
    strokesRef.current = [...strokesRef.current, stroke];
    scheduleRedraw();
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const stroke = activeStrokeRef.current;
    if (!stroke || event.pointerId !== activePointerRef.current) return;
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const sample of samples.length ? samples : [event.nativeEvent]) {
      const point = pointFrom(sample);
      const last = stroke[stroke.length - 1];
      if (!last || Math.hypot(point.x - last.x, point.y - last.y) >= 0.75) stroke.push(point);
    }
    scheduleRedraw();
  }

  function endStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.pointerId !== activePointerRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    activePointerRef.current = null;
    activeStrokeRef.current = null;
    scheduleRedraw();
    notify();
  }

  return (
    <div
      ref={containerRef}
      className={cn(
        "relative w-full overflow-hidden rounded-md border border-slate-300 bg-white",
        disabled && "opacity-60",
        className,
      )}
    >
      <canvas
        ref={canvasRef}
        aria-label="Signature drawing area"
        role="img"
        className={cn("block", disabled ? "cursor-not-allowed" : "cursor-crosshair")}
        style={{ touchAction: "none", height: PAD_HEIGHT }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endStroke}
        onPointerCancel={endStroke}
        onLostPointerCapture={endStroke}
      />
      <div className="pointer-events-none absolute inset-x-6 bottom-10 border-b border-dashed border-slate-300" />
    </div>
  );
}
