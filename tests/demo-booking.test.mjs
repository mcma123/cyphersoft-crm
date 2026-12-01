import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

const bundle = await build({
  stdin: {
    contents: "export * from './convex/demoBooking.lib';",
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, platform: "node", format: "cjs", packages: "external",
});
const loaded = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  () => { throw new Error("unexpected require"); }, loaded, loaded.exports,
);
const {
  canAttachDemoMeeting,
  canLinkUnmatchedRecord,
  dealBelongsToOrganization,
  leadBelongsToOrganization,
  requireSingleDemoSource,
  searchDemoOpportunityOptions,
  shouldProjectDemo,
} = loaded.exports;

const organizations = [
  { _id: "s1", name: "Greenside High" },
  { _id: "s2", name: "Hillview Primary" },
  { _id: "s3", name: "Old Organization", archivedAt: "2026-01-01" },
];
const lead = (overrides) => ({
  _id: "l1", organizationId: "s1", company: "Greenside High", name: "Thandi Mokoena", firstName: "Thandi",
  lastName: "Mokoena", email: "thandi@greenside.co.za", status: "Working", ownerName: "Tubs",
  updatedAt: "2026-10-01", ...overrides,
});
const deal = (overrides) => ({
  _id: "d1", organizationId: "s1", account: "Greenside High", name: "Greenside robotics 2027",
  contactName: "Mr Dlamini", contactEmail: "dlamini@greenside.co.za", stage: "Contacted",
  status: "On Track", ownerName: "Tubs", updatedAt: "2026-10-02", ...overrides,
});

test("a demo needs exactly one lead or deal source", () => {
  assert.equal(requireSingleDemoSource({}).ok, false);
  assert.equal(requireSingleDemoSource({ sourceLeadId: "l1", sourceDealId: "d1" }).ok, false);
  assert.deepEqual(requireSingleDemoSource({ sourceLeadId: "l1" }), { ok: true, kind: "lead", id: "l1" });
  assert.deepEqual(requireSingleDemoSource({ sourceDealId: "d1" }), { ok: true, kind: "deal", id: "d1" });
});

test("sources must belong to the chosen organization", () => {
  assert.equal(leadBelongsToOrganization(lead(), organizations[0]), true);
  assert.equal(leadBelongsToOrganization(lead({ organizationId: "s2" }), organizations[0]), false);
  assert.equal(leadBelongsToOrganization(lead({ organizationId: undefined }), organizations[0]), true);
  assert.equal(dealBelongsToOrganization(deal({ organizationId: undefined }), organizations[1], { organizationId: "s2" }), true);
  assert.equal(dealBelongsToOrganization(deal({ organizationId: undefined, account: "Other" }), organizations[0]), false);
});

test("organization-scoped search lists open leads and deals, newest first", () => {
  const results = searchDemoOpportunityOptions({
    leads: [
      lead(),
      lead({ _id: "l2", status: "Converted" }),
      lead({ _id: "l3", archivedAt: "2026-02-02" }),
      lead({ _id: "l4", organizationId: "s2", company: "Hillview Primary" }),
    ],
    deals: [deal(), deal({ _id: "d2", status: "Closed Lost" })],
    organizations,
    search: "",
    organizationId: "s1",
  });
  assert.deepEqual(results.map((item) => `${item.kind}:${item.id}`), ["deal:d1", "lead:l1"]);
  assert.equal(results[0].email, "dlamini@greenside.co.za");
  assert.equal(results[1].title, "Thandi Mokoena");
});

test("unscoped search needs two characters and fills in the organization", () => {
  const input = { leads: [lead()], deals: [deal()], organizations, organizationId: undefined };
  assert.deepEqual(searchDemoOpportunityOptions({ ...input, search: "g" }), []);
  const results = searchDemoOpportunityOptions({ ...input, search: "robotics" });
  assert.equal(results.length, 1);
  assert.equal(results[0].kind, "deal");
  assert.equal(results[0].organizationId, "s1");
  assert.equal(results[0].organizationName, "Greenside High");
  assert.deepEqual(
    searchDemoOpportunityOptions({ ...input, search: "", organizationId: "s3" }),
    [],
    "archived organizations are not bookable",
  );
});

// Eagle House (30 Nov 2026): the lead was converted and its deal had no organization, and no organization of
// that name existed, so the picker hid it. It is now offered as "No organization yet".
test("unscoped search offers a lead or deal whose organization isn't in Organizations yet", () => {
  const eagleLead = lead({ _id: "l9", organizationId: undefined, company: "Eagle house", name: "Charl Ludick",
    firstName: "Charl", lastName: "Ludick", status: "Converted" });
  const eagleDeal = deal({ _id: "d9", organizationId: undefined, account: "Eagle house", name: "Eagle house",
    sourceLeadId: "l9" });
  const results = searchDemoOpportunityOptions({
    leads: [eagleLead], deals: [eagleDeal], organizations, search: "eagle house",
  });
  assert.deepEqual(results.map((item) => [item.kind, item.id, item.organizationId, item.accountName]), [
    ["deal", "d9", null, "Eagle house"],
  ], "converted lead stays hidden; its deal is offered without an organization");
  assert.match(results[0].subtitle, /No organization yet/);
  assert.deepEqual(
    searchDemoOpportunityOptions({ leads: [eagleLead], deals: [eagleDeal], organizations, search: "", organizationId: "s1" }),
    [],
    "an organization-scoped search still lists only that organization's records",
  );
});

test("only records with no organization link and no same-named organization can be linked when booking", () => {
  assert.equal(canLinkUnmatchedRecord({ name: "Eagle house" }, organizations), true);
  assert.equal(canLinkUnmatchedRecord({ name: "greenside high" }, organizations), false, "named after an existing organization");
  assert.equal(canLinkUnmatchedRecord({ name: "Old Organization" }, organizations), true, "archived organizations don't count");
  assert.equal(canLinkUnmatchedRecord({ organizationId: "s2", name: "Eagle house" }, organizations), false, "already linked");
  assert.equal(canLinkUnmatchedRecord({ name: "Eagle house", sourceLeadOrganizationId: "s2" }, organizations), false);
});

test("an active linked meeting replaces the demo's own calendar entry", () => {
  const active = new Set(["e1"]);
  assert.equal(shouldProjectDemo({ status: "Scheduled" }, active), true);
  assert.equal(shouldProjectDemo({ status: "Scheduled", calendarEventId: "e1" }, active), false);
  assert.equal(shouldProjectDemo({ status: "Scheduled", calendarEventId: "e2" }, active), true);
  assert.equal(shouldProjectDemo({ status: "Cancelled" }, active), false);
});

test("meetings attach only to upcoming demos without an active meeting", () => {
  assert.equal(canAttachDemoMeeting({ status: "Scheduled" }, null).ok, true);
  assert.equal(canAttachDemoMeeting({ status: "Rescheduled" }, { eventStatus: "cancelled" }).ok, true);
  assert.equal(canAttachDemoMeeting({ status: "Scheduled" }, { eventStatus: "scheduled" }).ok, false);
  assert.equal(canAttachDemoMeeting({ status: "Completed" }, null).ok, false);
});
