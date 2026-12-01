import {
  DEFAULT_LIST_SORT,
  RECENTLY_ADDED_OPTION,
  RECENTLY_UPDATED_OPTION,
  type ListSort,
  type SortAccessors,
  type SortOption,
} from "../../../../convex/listSort.lib.ts";

// Contacts sort. The list loads in full, so the page sorts client-side.
export const CONTACT_SORT_OPTIONS: readonly SortOption[] = [
  RECENTLY_UPDATED_OPTION,
  RECENTLY_ADDED_OPTION,
  { key: "fullName", label: "Name", kind: "text", defaultDir: "asc" },
  { key: "lastName", label: "Last name", kind: "text", defaultDir: "asc" },
  { key: "lastActivityAt", label: "Last activity", kind: "date", defaultDir: "desc" },
];

export const DEFAULT_CONTACT_SORT: ListSort = DEFAULT_LIST_SORT;

export type SortableContact = {
  fullName: string;
  lastName?: string | null;
  lastActivityAt: string | null;
  createdAt?: string | null;
  updatedAt: string;
};

// Contacts without a stored last name fall back to the last word of the full name.
function lastNameOf(contact: SortableContact) {
  if (contact.lastName?.trim()) return contact.lastName.trim();
  const parts = contact.fullName.trim().split(/\s+/);
  return parts.length > 1 ? parts[parts.length - 1] : contact.fullName.trim();
}

export const CONTACT_SORT_ACCESSORS: SortAccessors<SortableContact> = {
  updatedAt: (contact) => contact.updatedAt,
  createdAt: (contact) => contact.createdAt,
  fullName: (contact) => contact.fullName,
  lastName: lastNameOf,
  lastActivityAt: (contact) => contact.lastActivityAt,
};
