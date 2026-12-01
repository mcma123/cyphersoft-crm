import assert from "node:assert/strict";
import test from "node:test";
import {
  filterValue,
  isSavedViewModule,
  normalizeSavedViewName,
  sameSavedViewConfiguration,
  validateSavedViewConfiguration,
  type SavedViewConfiguration,
} from "../convex/savedViews.lib.ts";
import { normalizeTaskViewConfiguration, taskViewSort, withTaskViewSort } from "../src/features/tasks/application/task-views.ts";
import { normalizeOrganizationViewConfiguration, organizationViewSort } from "../src/features/organizations/application/organization-views.ts";
import { contactViewSort, normalizeContactViewConfiguration } from "../src/features/contacts/application/contact-views.ts";
import { accountViewSort, normalizeAccountViewConfiguration } from "../src/features/accounts/application/account-views.ts";
import { demoViewSort, normalizeDemoViewConfiguration } from "../src/features/demos/application/demo-views.ts";
import { sortRecords } from "../convex/listSort.lib.ts";
import { ORGANIZATION_SORT_ACCESSORS, ORGANIZATION_SORT_OPTIONS } from "../convex/organizationSort.lib.ts";
import { TASK_SORT_ACCESSORS, TASK_SORT_OPTIONS } from "../src/features/tasks/application/task-sort.ts";

const base: SavedViewConfiguration = {
  filters: [{ column: "status", value: " To Do " }],
  searchText: "  price list ",
  displayMode: "kanban",
  visibleColumns: ["title", "dueDate"],
  pageSize: 100,
  options: { scope: "mine", archiveScope: "active" },
};

test("valid configurations are trimmed and copied", () => {
  const result = validateSavedViewConfiguration(base);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.configuration.filters, [{ column: "status", value: "To Do" }]);
  assert.equal(result.configuration.searchText, "price list");
  assert.deepEqual(result.configuration.options, { scope: "mine", archiveScope: "active" });
  assert.equal(filterValue(result.configuration, "status"), "To Do");
  assert.equal(filterValue(result.configuration, "owner"), undefined);
});

test("invalid configurations are rejected with a reason", () => {
  const cases: Array<Partial<SavedViewConfiguration>> = [
    { filters: [{ column: "status", value: "a" }, { column: "status", value: "b" }] },
    { filters: [{ column: "bad column", value: "a" }] },
    { filters: [{ column: "status", value: "  " }] },
    { filters: Array.from({ length: 26 }, (_, index) => ({ column: `c${index}`, value: "x" })) },
    { searchText: "x".repeat(501) },
    { displayMode: "Kanban View" },
    { visibleColumns: ["title", "title"] },
    { pageSize: 0 },
    { pageSize: 1.5 },
    { options: { "bad key": "x" } },
  ];
  for (const change of cases) {
    const result = validateSavedViewConfiguration({ ...base, ...change });
    assert.equal(result.ok, false, JSON.stringify(change));
  }
});

test("view names and modules are validated", () => {
  assert.deepEqual(normalizeSavedViewName("  My   overdue  "), { ok: true, name: "My overdue" });
  assert.equal(normalizeSavedViewName("   ").ok, false);
  assert.equal(normalizeSavedViewName("x".repeat(81)).ok, false);
  assert.equal(isSavedViewModule("tasks"), true);
  assert.equal(isSavedViewModule("leads"), false);
});


test("module view normalizers keep a valid sortKey/sortDir", () => {
  const tasks = normalizeTaskViewConfiguration({ options: { scope: "all", sortKey: "priority", sortDir: "asc" } });
  assert.deepEqual(tasks.options, { scope: "all", archiveScope: "active", sortKey: "priority", sortDir: "asc" });
  assert.deepEqual(taskViewSort(tasks), { key: "priority", dir: "asc" });

  const organizations = normalizeOrganizationViewConfiguration({ options: { archiveScope: "archived", sortKey: "employeeCount", sortDir: "desc" } });
  assert.deepEqual(organizations.options, { archiveScope: "archived", sortKey: "employeeCount", sortDir: "desc" });
  assert.deepEqual(organizationViewSort(organizations), { key: "employeeCount", dir: "desc" });

  const contacts = normalizeContactViewConfiguration({ options: { sortKey: "lastName" } });
  assert.deepEqual(contactViewSort(contacts), { key: "lastName", dir: "asc" });

  const accounts = normalizeAccountViewConfiguration({ options: { sortKey: "openDeals", sortDir: "desc" } });
  assert.deepEqual(accountViewSort(accounts), { key: "openDeals", dir: "desc" });

  const demos = normalizeDemoViewConfiguration({ options: { sortKey: "followUpDate", sortDir: "desc" } });
  assert.deepEqual(demos.options, { sortKey: "followUpDate", sortDir: "desc" });
});

test("invalid or default sorts fall back and are not stored", () => {
  const tasks = normalizeTaskViewConfiguration({ options: { sortKey: "colour", sortDir: "asc" } });
  assert.deepEqual(tasks.options, { scope: "mine", archiveScope: "active" });
  assert.deepEqual(taskViewSort(tasks), { key: "dueDate", dir: "asc" });

  const organizations = normalizeOrganizationViewConfiguration({ options: { sortKey: "dueDate", sortDir: "desc" } });
  assert.deepEqual(organizations.options, { archiveScope: "active" });
  assert.deepEqual(organizationViewSort(organizations), { key: "updatedAt", dir: "desc" });

  assert.deepEqual(demoViewSort(normalizeDemoViewConfiguration({ options: { sortKey: "employeeCount" } })), {
    key: "scheduled",
    dir: "asc",
  });
  // An explicit default is omitted, and an invalid direction uses the option's default direction.
  assert.deepEqual(normalizeContactViewConfiguration({ options: { sortKey: "updatedAt", sortDir: "desc" } }).options, {
    archiveScope: "active",
  });
  assert.deepEqual(accountViewSort(normalizeAccountViewConfiguration({ options: { sortKey: "name", sortDir: "up" } })), {
    key: "name",
    dir: "asc",
  });

  const changed = withTaskViewSort(tasks, { key: "title", dir: "desc" });
  assert.deepEqual(changed.options, { scope: "mine", archiveScope: "active", sortKey: "title", sortDir: "desc" });
  assert.deepEqual(withTaskViewSort(changed, { key: "dueDate", dir: "asc" }).options, { scope: "mine", archiveScope: "active" });
});

test("task priority and organization accessors order records as labelled", () => {
  const base = { dueDate: null, completedAt: null, updatedAt: "2026-01-01" };
  const tasks = [
    { id: "a", title: "A", priority: "Low", ...base },
    { id: "b", title: "B", priority: "Urgent", ...base },
    { id: "c", title: "C", priority: "Medium", ...base },
  ];
  assert.deepEqual(
    sortRecords(tasks, { key: "priority", dir: "desc" }, TASK_SORT_OPTIONS, TASK_SORT_ACCESSORS).map((task) => task.id),
    ["b", "c", "a"],
  );
  const organization = { name: "x", employeeCount: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01" };
  const organizations = [
    { _id: "1", ...organization, nextFollowUpAt: "" },
    { _id: "2", ...organization, nextFollowUpAt: "2026-03-01" },
    { _id: "3", ...organization, nextFollowUpAt: "2026-02-01" },
  ];
  assert.deepEqual(
    sortRecords(organizations, { key: "nextFollowUpAt", dir: "asc" }, ORGANIZATION_SORT_OPTIONS, ORGANIZATION_SORT_ACCESSORS).map((s) => s._id),
    ["3", "2", "1"],
  );
});

test("a saved view has unsaved changes only when what it stores differs", () => {
  const stored: SavedViewConfiguration = {
    filters: [{ column: "status", value: "To Do" }],
    searchText: "",
    displayMode: "list",
    visibleColumns: ["title", "dueDate"],
    pageSize: 50,
    options: { scope: "mine", sortKey: "dueDate" },
  };
  // Option key order does not count as a change.
  assert.equal(
    sameSavedViewConfiguration(stored, { ...stored, options: { sortKey: "dueDate", scope: "mine" } }),
    true,
  );
  assert.equal(sameSavedViewConfiguration(stored, { ...stored, options: { ...stored.options, scope: "team" } }), false);
  assert.equal(sameSavedViewConfiguration(stored, { ...stored, filters: [] }), false);
  assert.equal(sameSavedViewConfiguration(stored, { ...stored, searchText: "follow" }), false);
});
