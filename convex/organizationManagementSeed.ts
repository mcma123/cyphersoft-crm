import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import {
  decisionProcesses as mockDecisionProcesses,
  demos as mockDemos,
  meetings as mockMeetings,
  organizationContacts as mockOrganizationContacts,
  organizations as mockOrganizations,
  tasks as mockTasks,
} from "../src/lib/mock-data";

export const organizationSeedRecords = mockOrganizations;
export const organizationContactSeedRecords = mockOrganizationContacts;
export const demoSeedRecords = mockDemos;
export const meetingSeedRecords = mockMeetings;
export const taskSeedRecords = mockTasks;
export const decisionProcessSeedRecords = mockDecisionProcesses;

export function normalizeMatchText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function toIsoDateTime(date: string, time: string) {
  const normalizedTime = time.trim().length === 5 ? `${time.trim()}:00` : time.trim();
  return `${date.trim()}T${normalizedTime}.000Z`;
}

export function parseReminderAt(value: string) {
  const [date, time] = value.trim().split(/\s+/);
  if (!date || !time) {
    return "";
  }

  return toIsoDateTime(date, time);
}

export function addMinutesToIso(iso: string, minutesToAdd: number) {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) {
    return "";
  }

  return new Date(timestamp + minutesToAdd * 60_000).toISOString();
}

export function durationToMinutes(value: string) {
  const normalized = value.trim().toLowerCase();
  if (normalized.endsWith("h")) {
    return Number.parseInt(normalized, 10) * 60;
  }

  if (normalized.endsWith("m")) {
    return Number.parseInt(normalized, 10);
  }

  return 60;
}

export async function resolveActiveUserIdByName(ctx: MutationCtx, fullName: string) {
  const normalizedFullName = fullName.trim().toLowerCase();
  if (!normalizedFullName) {
    return null;
  }

  const users = await ctx.db
    .query("users")
    .withIndex("by_status", (builder: any) => builder.eq("status", "active"))
    .collect();

  const match = users.find((user: any) => user.fullName.trim().toLowerCase() === normalizedFullName);
  return (match?._id as Id<"users"> | undefined) ?? null;
}

export function findSeedOrganizationByLegacyId(legacyOrganizationId: string) {
  return organizationSeedRecords.find((organization) => organization.id === legacyOrganizationId) ?? null;
}

export function findOrganizationIdByName<T extends { name: string; id: string }>(
  organizations: T[],
  organizationName: string,
) {
  const normalizedOrganizationName = normalizeMatchText(organizationName);
  if (!normalizedOrganizationName) {
    return null;
  }

  const exact = organizations.find((organization) => normalizeMatchText(organization.name) === normalizedOrganizationName);
  if (exact) {
    return exact.id;
  }

  const fuzzy = organizations.find((organization) => {
    const normalizedExisting = normalizeMatchText(organization.name);
    return (
      normalizedExisting.includes(normalizedOrganizationName) ||
      normalizedOrganizationName.includes(normalizedExisting)
    );
  });

  return fuzzy?.id ?? null;
}

export function findContactIdByName<T extends { fullName: string; organizationId?: string | null; id: string }>(
  contacts: T[],
  fullName: string,
  organizationId?: string | null,
) {
  const normalizedName = normalizeMatchText(fullName);
  const exact = contacts.find(
    (contact) =>
      normalizeMatchText(contact.fullName) === normalizedName &&
      (!organizationId || contact.organizationId === organizationId),
  );

  if (exact) {
    return exact.id;
  }

  const fuzzy = contacts.find(
    (contact) =>
      (normalizeMatchText(contact.fullName).includes(normalizedName) ||
        normalizedName.includes(normalizeMatchText(contact.fullName))) &&
      (!organizationId || contact.organizationId === organizationId),
  );

  return fuzzy?.id ?? null;
}

