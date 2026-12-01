import { useCallback, useRef, useState, type DragEvent } from "react";

// Presentation-only drag-and-drop for kanban boards (native HTML5 drag, no library).
// Features supply which moves are allowed and the authoritative mutation; this hook
// only tracks the drag, highlights columns, and shows the card in its new column until
// the mutation settles (the reactive Convex query then carries the saved value).

export type KanbanColumnDropState = "idle" | "accept" | "over" | "blocked";

type UseKanbanDragOptions<TItem, TColumn extends string> = {
  enabled: boolean;
  getId: (item: TItem) => string;
  getColumn: (item: TItem) => TColumn;
  canDrag?: (item: TItem) => boolean;
  canDrop: (item: TItem, column: TColumn) => boolean;
  onMove: (item: TItem, column: TColumn) => Promise<void>;
};

export function useKanbanDrag<TItem, TColumn extends string>({
  enabled,
  getId,
  getColumn,
  canDrag,
  canDrop,
  onMove,
}: UseKanbanDragOptions<TItem, TColumn>) {
  const draggingRef = useRef<TItem | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overColumn, setOverColumn] = useState<TColumn | null>(null);
  const [pendingMoves, setPendingMoves] = useState<ReadonlyMap<string, TColumn>>(new Map());

  const columnOf = useCallback(
    (item: TItem) => pendingMoves.get(getId(item)) ?? getColumn(item),
    [pendingMoves, getId, getColumn],
  );

  const isDraggable = (item: TItem) =>
    enabled && !pendingMoves.has(getId(item)) && (canDrag?.(item) ?? true);

  const accepts = (column: TColumn) => {
    const item = draggingRef.current;
    return Boolean(item) && columnOf(item as TItem) !== column && canDrop(item as TItem, column);
  };

  const endDrag = () => {
    draggingRef.current = null;
    setDraggingId(null);
    setOverColumn(null);
  };

  const cardProps = (item: TItem) => {
    if (!isDraggable(item)) return { draggable: false };
    return {
      draggable: true,
      onDragStart: (event: DragEvent<HTMLElement>) => {
        draggingRef.current = item;
        setDraggingId(getId(item));
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", getId(item));
      },
      onDragEnd: endDrag,
    };
  };

  const columnProps = (column: TColumn) => ({
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!accepts(column)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      if (overColumn !== column) setOverColumn(column);
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
      setOverColumn((current) => (current === column ? null : current));
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      const item = draggingRef.current;
      const allowed = accepts(column);
      endDrag();
      if (!item || !allowed) return;
      const id = getId(item);
      setPendingMoves((current) => new Map(current).set(id, column));
      void onMove(item, column)
        .catch(() => undefined)
        .finally(() =>
          setPendingMoves((current) => {
            const next = new Map(current);
            next.delete(id);
            return next;
          }),
        );
    },
  });

  const columnState = (column: TColumn): KanbanColumnDropState => {
    if (!draggingId) return "idle";
    if (!accepts(column)) return "blocked";
    return overColumn === column ? "over" : "accept";
  };

  return {
    columnOf,
    cardProps,
    columnProps,
    columnState,
    isDragging: (item: TItem) => draggingId === getId(item),
    isPending: (item: TItem) => pendingMoves.has(getId(item)),
  };
}

// Shared column highlight classes so every board signals drop targets the same way.
export function kanbanColumnClassName(state: KanbanColumnDropState) {
  switch (state) {
    case "over":
      return "ring-2 ring-primary bg-primary/5";
    case "accept":
      return "ring-1 ring-dashed ring-primary/40";
    case "blocked":
      return "opacity-50";
    default:
      return "";
  }
}
