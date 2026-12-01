// A record's name as a real link to its deep link, so people can right-click → "Open link in new
// tab", middle-click, or Ctrl/Cmd-click to open the record in another tab and keep their place.
// A plain left click keeps the list's own behaviour (open the drawer in place, or toggle selection
// in selection mode) through `onOpen`. Presentation-only: URLs come from globalSearchDestination.
import type { MouseEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { globalSearchDestination, type GlobalSearchType } from "./global-search-navigation";

export type RecordLinkKind = Exclude<GlobalSearchType, "account" | "product">;

export function recordHref(kind: RecordLinkKind, id: string) {
  const destination = globalSearchDestination({ id, type: kind, title: "", subtitle: "" });
  return `${destination.to}?${new URLSearchParams(destination.search).toString()}`;
}

/** Plain left click with no modifier: handle it in the page instead of navigating. */
export function isPlainLeftClick(event: MouseEvent) {
  return event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
}

export function RecordLink({
  kind,
  id,
  onOpen,
  children,
  className,
  title,
}: {
  kind: RecordLinkKind;
  id: string;
  /** What a plain left click does (usually the row's own click handler). */
  onOpen: () => void;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <a
      href={recordHref(kind, id)}
      title={title}
      // Kanban cards drag as a whole; dragging the name must not drag the link instead.
      draggable={false}
      onClick={(event) => {
        // The row has its own click handler; the link decides what this click does.
        event.stopPropagation();
        if (!isPlainLeftClick(event)) return;
        event.preventDefault();
        onOpen();
      }}
      className={cn(
        "text-inherit underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none",
        className,
      )}
    >
      {children}
    </a>
  );
}
