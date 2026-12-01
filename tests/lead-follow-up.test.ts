import assert from "node:assert/strict";
import test from "node:test";
import {
  formatFollowUpOption,
  leadNextFollowUpMap,
  leadTaskTagsMap,
  matchesLeadTag,
  matchesNextFollowUp,
  NO_FOLLOW_UP,
  nextFollowUpOptions,
} from "../convex/leadFollowUp.lib.ts";
import { countLeadsForView, matchesLeadExactFilter } from "../convex/leadViewCounts.lib.ts";
import { isOpenFollowUpTask, leadFollowUpTaskFields } from "../convex/taskFollowUp.lib.ts";
import {
  createDefaultLeadViewConfiguration,
  sameLeadViewConfiguration,
} from "../src/features/leads/application/lead-views.ts";

function task(overrides: Partial<{
  type: string;
  status: string;
  dueDate: string;
  linkedEntityType: string;
  linkedEntityId: string;
  archivedAt: string;
}> = {}) {
  return {
    type: "Follow-up",
    status: "To Do",
    dueDate: "2026-10-27",
    linkedEntityType: "lead",
    linkedEntityId: "lead-a",
    ...overrides,
  };
}

test("a lead's next follow-up is its earliest open Follow-up task", () => {
  const map = leadNextFollowUpMap([
    task({ dueDate: "2026-10-29" }),
    task({ dueDate: "2026-10-24" }),
    // Ignored: done, archived, not a follow-up, no date, or linked to something else.
    task({ dueDate: "2026-10-20", status: "Done" }),
    task({ dueDate: "2026-10-21", archivedAt: "2026-10-22T00:00:00.000Z" }),
    task({ dueDate: "2026-10-22", type: "Call" }),
    task({ dueDate: "" }),
    task({ dueDate: "2026-10-23", linkedEntityType: "deal" }),
    task({ linkedEntityId: "lead-b", dueDate: "2026-11-02", status: "In Progress" }),
  ]);
  assert.equal(map.get("lead-a"), "2026-10-24");
  assert.equal(map.get("lead-b"), "2026-11-02");
  assert.equal(map.has("lead-c"), false);
});

test("the open follow-up rule matches the one bulk creation uses to skip leads", () => {
  for (const candidate of [
    task(),
    task({ status: "Done" }),
    task({ type: "Call" }),
    task({ archivedAt: "2026-10-22T00:00:00.000Z" }),
  ]) {
    const counted = leadNextFollowUpMap([candidate]).has("lead-a");
    assert.equal(counted, isOpenFollowUpTask(candidate), JSON.stringify(candidate));
  }
});

test("Next follow-up filter values and labels", () => {
  assert.deepEqual(nextFollowUpOptions(["2026-10-29", "2026-10-24", "2026-10-29"]), [
    NO_FOLLOW_UP,
    "2026-10-24",
    "2026-10-29",
  ]);
  assert.equal(matchesNextFollowUp(undefined, NO_FOLLOW_UP), true);
  assert.equal(matchesNextFollowUp("2026-10-24", NO_FOLLOW_UP), false);
  assert.equal(matchesNextFollowUp("2026-10-24", "2026-10-24"), true);
  assert.equal(formatFollowUpOption(NO_FOLLOW_UP), "No follow-up");
  assert.equal(formatFollowUpOption(null), "No follow-up");
  assert.match(formatFollowUpOption("2026-10-23"), /23/);
  assert.match(formatFollowUpOption("2026-10-23"), /Oct/);
});

test("saved-view counts filter by next follow-up like the Leads list", () => {
  const leads = [
    { _id: "a", nextFollowUp: "2026-10-24" },
    { _id: "b", nextFollowUp: "2026-10-27" },
    { _id: "c" },
  ];
  assert.equal(countLeadsForView(leads, [{ column: "nextFollowUp", value: "none" }], ""), 1);
  assert.equal(countLeadsForView(leads, [{ column: "nextFollowUp", value: "2026-10-24" }], ""), 1);
  assert.equal(matchesLeadExactFilter({}, { column: "nextFollowUp", value: "2026-10-24" }), false);
});

test("bulk follow-up tasks use the lead drawer's title, label, and contact", () => {
  assert.deepEqual(leadFollowUpTaskFields({ name: "Pat Lee", company: "Rosebank High", contactName: "" }), {
    title: "Follow up with Pat Lee",
    linkedEntityLabel: "Pat Lee - Rosebank High",
    contactName: "Pat Lee",
  });
  assert.equal(
    leadFollowUpTaskFields({ name: "", company: "Rosebank High" }, "Second call").title,
    "Second call",
  );
  assert.equal(leadFollowUpTaskFields({ name: "", company: "" }).title, "Follow up with lead");
});

test("a saved view has unsaved changes only when its normalized configuration differs", () => {
  const stored = createDefaultLeadViewConfiguration();
  assert.equal(sameLeadViewConfiguration(stored, { ...stored }), true);
  assert.equal(
    sameLeadViewConfiguration(stored, {
      ...stored,
      filters: [{ column: "probability", value: "10" }],
    }),
    false,
  );
  // Whitespace-only differences normalize away.
  const withFilter = { ...stored, filters: [{ column: "tag" as const, value: "Campaign" }] };
  assert.equal(
    sameLeadViewConfiguration(withFilter, { ...stored, filters: [{ column: "tag", value: " Campaign " }] }),
    true,
  );
});

test("task tags count for the lead, done tasks included, archived and untagged ones not", () => {
  const map = leadTaskTagsMap([
    { linkedEntityType: "lead", linkedEntityId: "a", tag: "Week 43" },
    { linkedEntityType: "lead", linkedEntityId: "a", tag: "Week 43" },
    { linkedEntityType: "lead", linkedEntityId: "a", tag: "Expo callbacks" },
    { linkedEntityType: "lead", linkedEntityId: "b", tag: "Week 43", archivedAt: "2026-10-22T00:00:00.000Z" },
    { linkedEntityType: "lead", linkedEntityId: "c", tag: "" },
    { linkedEntityType: "deal", linkedEntityId: "d", tag: "Week 43" },
  ]);
  assert.deepEqual(map.get("a"), ["Week 43", "Expo callbacks"]);
  assert.equal(map.has("b"), false);
  assert.equal(map.has("c"), false);
  assert.equal(map.has("d"), false);
});

test("the Leads Tag filter matches a lead's own tag or a tag on its tasks", () => {
  assert.equal(matchesLeadTag("Campaign", ["Week 43"], "Week 43"), true);
  assert.equal(matchesLeadTag("Campaign", ["Week 43"], "Campaign"), true);
  assert.equal(matchesLeadTag("Campaign", [], "Week 43"), false);
  const leads = [
    { _id: "a", tag: "Campaign", followUpTags: ["Week 43"] },
    { _id: "b", tag: "Campaign" },
    { _id: "c", tag: "Week 43" },
  ];
  assert.equal(countLeadsForView(leads, [{ column: "tag", value: "Week 43" }], ""), 2);
  assert.equal(countLeadsForView(leads, [{ column: "tag", value: "Campaign" }], ""), 2);
  assert.equal(matchesLeadExactFilter({ tag: "Campaign" }, { column: "tag", value: "Week 43" }), false);
});
