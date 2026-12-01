import {
  RECENTLY_ADDED_OPTION,
  RECENTLY_UPDATED_OPTION,
  type ListSort,
  type SortAccessors,
  type SortOption,
} from "../../../../convex/listSort.lib.ts";

// Demos sort. Demos load in full, so the page sorts client-side (also within board columns).
export const DEMO_SORT_OPTIONS: readonly SortOption[] = [
  { key: "scheduled", label: "Scheduled date", kind: "date", defaultDir: "asc" },
  RECENTLY_UPDATED_OPTION,
  RECENTLY_ADDED_OPTION,
  { key: "organizationName", label: "Organization", kind: "text", defaultDir: "asc" },
  { key: "followUpDate", label: "Follow-up date", kind: "date", defaultDir: "asc" },
];

export const DEFAULT_DEMO_SORT: ListSort = { key: "scheduled", dir: "asc" };

export type SortableDemo = {
  organizationName: string;
  scheduledDate: string;
  scheduledTime: string;
  followUpDate: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export const DEMO_SORT_ACCESSORS: SortAccessors<SortableDemo> = {
  // Workspace-local date + time (always stored) so every demo compares on the same basis.
  scheduled: (demo) => (demo.scheduledDate ? `${demo.scheduledDate} ${demo.scheduledTime || "00:00"}` : null),
  updatedAt: (demo) => demo.updatedAt,
  createdAt: (demo) => demo.createdAt,
  organizationName: (demo) => demo.organizationName,
  followUpDate: (demo) => demo.followUpDate,
};
