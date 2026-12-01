import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { writeFile, unlink } from "node:fs/promises";

const bundle = await build({
  stdin: {
    contents: `export { createLeadFollowUpTasks, listTasks, setTaskTag } from './convex/tasks';
export { listLeadsPage, listLeadFilterOptions } from './convex/leads';`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  packages: "external",
  logLevel: "silent",
});
const artifact = new URL(`./.lead-follow-up-tasks-${process.pid}.mjs`, import.meta.url);
await writeFile(artifact, bundle.outputFiles[0].text);
let h;
try {
  h = await import(artifact.href);
} finally {
  await unlink(artifact);
}

const now = "2026-10-22T08:00:00.000Z";

function fixture() {
  const lead = (id, overrides = {}) => ({
    _id: id, name: `Person ${id}`, company: "Rosebank High", contactName: "", email: `${id}@example.com`,
    status: "New", leadStatus: "New", ownerName: "Seller", ownerUserId: "seller", notes: [],
    createdAt: now, updatedAt: now, ...overrides,
  });
  const tables = {
    users: [{ _id: "seller", fullName: "Seller", name: "Seller", username: "seller", profileKey: "sales_only", status: "active" }],
    crm_leads: [
      lead("lead-1"),
      lead("lead-2"),
      lead("lead-open"),
      lead("lead-archived", { archivedAt: now }),
    ],
    crm_tasks: [
      {
        _id: "existing", title: "Follow up", type: "Follow-up", status: "To Do", dueDate: "2026-10-30",
        linkedEntityType: "lead", linkedEntityId: "lead-open", ownerName: "Seller",
      },
      {
        _id: "done", title: "Old follow-up", type: "Follow-up", status: "Done", dueDate: "2026-10-01",
        linkedEntityType: "lead", linkedEntityId: "lead-1", ownerName: "Seller",
      },
    ],
    audit_events: [],
    crm_dropdown_options: [
      { _id: "tag-week", field: "tag", name: "Week 43", nameKey: "week 43", position: 0 },
      { _id: "tag-campaign", field: "tag", name: "Campaign", nameKey: "campaign", position: 1 },
    ],
    crm_saved_views: [],
  };
  const all = () => Object.values(tables).flat();
  const db = {
    normalizeId(_table, id) { return id; },
    async get(id) { const row = all().find((r) => r._id === id); return row ? structuredClone(row) : null; },
    async patch(id, data) { const row = all().find((r) => r._id === id); assert.ok(row, id); Object.assign(row, data); },
    async insert(table, data) { tables[table] ??= []; const id = `${table}-${tables[table].length}`; tables[table].push({ _id: id, ...data }); return id; },
    query(table) {
      const conditions = [];
      const rows = () => structuredClone((tables[table] ?? []).filter((r) => conditions.every(([k, v]) => r[k] === v)));
      const builder = {
        withIndex(_name, fn) { const index = { eq(key, value) { conditions.push([key, value]); return index; }, gte() { return index; }, lte() { return index; } }; if (fn) fn(index); return builder; },
        filter() { return builder; },
        order() { return builder; },
        async collect() { return rows(); },
        async take(n) { return rows().slice(0, n); },
        async first() { return rows()[0] ?? null; },
        async unique() { return rows()[0] ?? null; },
      };
      return builder;
    },
  };
  const ctx = { db, auth: { async getUserIdentity() { return { subject: "seller" }; } }, scheduler: { async runAfter() {} } };
  return { ctx, tables };
}

const created = (tables) => tables.crm_tasks.filter((row) => row._id.startsWith("crm_tasks-"));

test("creates one Follow-up task per selected lead, linked to it and owned by the creator", async () => {
  const { ctx, tables } = fixture();
  const result = await h.createLeadFollowUpTasks._handler(ctx, {
    leadIds: ["lead-1", "lead-2"],
    dueDate: "2026-10-27",
    priority: "High",
  });
  assert.equal(result.created, 2);
  const tasks = created(tables);
  assert.deepEqual(tasks.map((row) => row.linkedEntityId), ["lead-1", "lead-2"]);
  for (const row of tasks) {
    assert.equal(row.type, "Follow-up");
    assert.equal(row.status, "To Do");
    assert.equal(row.priority, "High");
    assert.equal(row.dueDate, "2026-10-27");
    assert.equal(row.linkedEntityType, "lead");
    assert.equal(row.ownerUserId, "seller");
    assert.equal(row.ownerName, "Seller");
  }
  // A Done follow-up does not block a new one; the default title names the lead.
  assert.equal(tasks[0].title, "Follow up with Person lead-1");
  assert.equal(tasks[0].linkedEntityLabel, "Person lead-1 - Rosebank High");
  assert.equal(tables.audit_events.filter((event) => event.eventType === "task.created").length, 2);
});

test("a custom name is used for every task in the batch", async () => {
  const { ctx, tables } = fixture();
  await h.createLeadFollowUpTasks._handler(ctx, {
    leadIds: ["lead-1", "lead-2"],
    dueDate: "2026-10-28",
    title: "Second call after workbook demo",
  });
  assert.deepEqual(
    created(tables).map((row) => row.title),
    ["Second call after workbook demo", "Second call after workbook demo"],
  );
});

test("leads with an open follow-up, archived leads, and missing leads are skipped and counted", async () => {
  const { ctx, tables } = fixture();
  const result = await h.createLeadFollowUpTasks._handler(ctx, {
    leadIds: ["lead-1", "lead-open", "lead-archived", "lead-gone"],
    dueDate: "2026-10-27",
  });
  assert.equal(result.created, 1);
  assert.equal(result.skippedOpenFollowUp, 1);
  assert.equal(result.skippedArchived, 1);
  assert.equal(result.skippedMissing, 1);
  assert.deepEqual(created(tables).map((row) => row.linkedEntityId), ["lead-1"]);
});

test("an invalid due date or more than 100 leads is refused and creates nothing", async () => {
  const { ctx, tables } = fixture();
  await assert.rejects(
    () => h.createLeadFollowUpTasks._handler(ctx, { leadIds: ["lead-1"], dueDate: "2026-02-31" }),
    /valid follow-up due date/,
  );
  const tooMany = Array.from({ length: 101 }, (_, index) => `lead-${index}`);
  await assert.rejects(
    () => h.createLeadFollowUpTasks._handler(ctx, { leadIds: tooMany, dueDate: "2026-10-27" }),
    /limited to 100/,
  );
  assert.equal(created(tables).length, 0);
});

test("a tag from the shared list is saved on every task in the batch and can be filtered in Tasks", async () => {
  const { ctx, tables } = fixture();
  // A different capitalisation stores the listed spelling.
  await h.createLeadFollowUpTasks._handler(ctx, {
    leadIds: ["lead-1", "lead-2"],
    dueDate: "2026-10-27",
    tag: "week 43",
  });
  assert.deepEqual(created(tables).map((row) => row.tag), ["Week 43", "Week 43"]);

  const tagged = await h.listTasks._handler(ctx, { scope: "mine", tag: "Week 43" });
  assert.deepEqual(tagged.tasks.map((task) => task.linkedEntityId).sort(), ["lead-1", "lead-2"]);
  assert.ok(tagged.filters.tags.includes("Week 43"));
  const other = await h.listTasks._handler(ctx, { scope: "mine", tag: "Campaign" });
  assert.equal(other.tasks.length, 0);
});

test("an unlisted tag is refused before any task is created; blank means no tag", async () => {
  const { ctx, tables } = fixture();
  await assert.rejects(
    () => h.createLeadFollowUpTasks._handler(ctx, { leadIds: ["lead-1"], dueDate: "2026-10-27", tag: "Not a tag" }),
    /Choose a tag from the list/,
  );
  assert.equal(created(tables).length, 0);
  await h.createLeadFollowUpTasks._handler(ctx, { leadIds: ["lead-1"], dueDate: "2026-10-27", tag: "  " });
  assert.equal(created(tables)[0].tag, undefined);
});

test("a task's tag can be changed or removed from the task panel", async () => {
  const { ctx, tables } = fixture();
  await h.createLeadFollowUpTasks._handler(ctx, { leadIds: ["lead-1"], dueDate: "2026-10-27" });
  const [task] = created(tables);
  assert.deepEqual(await h.setTaskTag._handler(ctx, { taskId: task._id, tag: "Campaign" }), { changed: true });
  assert.equal(task.tag, "Campaign");
  assert.deepEqual(await h.setTaskTag._handler(ctx, { taskId: task._id, tag: "campaign" }), { changed: false });
  await h.setTaskTag._handler(ctx, { taskId: task._id, tag: "" });
  assert.equal(task.tag, undefined);
});

test("leads tagged through their follow-up tasks show up in the Leads Tag filter; their own tag is kept", async () => {
  const { ctx, tables } = fixture();
  tables.crm_leads.find((lead) => lead._id === "lead-1").tag = "Campaign";
  tables.workspace_settings ??= [{ _id: "settings", timeZone: "Africa/Johannesburg" }];
  tables.crm_deals ??= [];
  await h.createLeadFollowUpTasks._handler(ctx, { leadIds: ["lead-1", "lead-2"], dueDate: "2026-10-27", tag: "Week 43" });

  const page = await h.listLeadsPage._handler(ctx, {
    cursor: null,
    filters: [{ column: "tag", value: "Week 43" }],
    pageSize: 100,
  });
  assert.deepEqual(page.leads.map((lead) => lead.id).sort(), ["lead-1", "lead-2"]);
  // The lead's own tag still matches and is unchanged.
  assert.equal(tables.crm_leads.find((lead) => lead._id === "lead-1").tag, "Campaign");
  const campaign = await h.listLeadsPage._handler(ctx, {
    cursor: null,
    filters: [{ column: "tag", value: "Campaign" }],
    pageSize: 100,
  });
  assert.deepEqual(campaign.leads.map((lead) => lead.id), ["lead-1"]);

  const options = await h.listLeadFilterOptions._handler(ctx, { column: "tag" });
  assert.ok(options.includes("Week 43"));
  assert.ok(options.includes("Campaign"));
});
