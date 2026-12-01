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
  dealBelongsToSchool,
  leadBelongsToSchool,
  requireSingleDemoSource,
  searchDemoOpportunityOptions,
  shouldProjectDemo,
} = loaded.exports;

const schools = [
  { _id: "s1", name: "Greenside High" },
  { _id: "s2", name: "Hillview Primary" },
  { _id: "s3", name: "Old School", archivedAt: "2026-01-01" },
];
const lead = (overrides) => ({
  _id: "l1", schoolId: "s1", company: "Greenside High", name: "Thandi Mokoena", firstName: "Thandi",
  lastName: "Mokoena", email: "thandi@greenside.co.za", status: "Working", ownerName: "Tubs",
  updatedAt: "2026-10-01", ...overrides,
});
const deal = (overrides) => ({
  _id: "d1", schoolId: "s1", account: "Greenside High", name: "Greenside robotics 2027",
  contactName: "Mr Dlamini", contactEmail: "dlamini@greenside.co.za", stage: "Contacted",
  status: "On Track", ownerName: "Tubs", updatedAt: "2026-10-02", ...overrides,
});

test("a demo needs exactly one lead or deal source", () => {
  assert.equal(requireSingleDemoSource({}).ok, false);
  assert.equal(requireSingleDemoSource({ sourceLeadId: "l1", sourceDealId: "d1" }).ok, false);
  assert.deepEqual(requireSingleDemoSource({ sourceLeadId: "l1" }), { ok: true, kind: "lead", id: "l1" });
  assert.deepEqual(requireSingleDemoSource({ sourceDealId: "d1" }), { ok: true, kind: "deal", id: "d1" });
});

test("sources must belong to the chosen school", () => {
  assert.equal(leadBelongsToSchool(lead(), schools[0]), true);
  assert.equal(leadBelongsToSchool(lead({ schoolId: "s2" }), schools[0]), false);
  assert.equal(leadBelongsToSchool(lead({ schoolId: undefined }), schools[0]), true);
  assert.equal(dealBelongsToSchool(deal({ schoolId: undefined }), schools[1], { schoolId: "s2" }), true);
  assert.equal(dealBelongsToSchool(deal({ schoolId: undefined, account: "Other" }), schools[0]), false);
});

test("school-scoped search lists open leads and deals, newest first", () => {
  const results = searchDemoOpportunityOptions({
    leads: [
      lead(),
      lead({ _id: "l2", status: "Converted" }),
      lead({ _id: "l3", archivedAt: "2026-02-02" }),
      lead({ _id: "l4", schoolId: "s2", company: "Hillview Primary" }),
    ],
    deals: [deal(), deal({ _id: "d2", status: "Closed Lost" })],
    schools,
    search: "",
    schoolId: "s1",
  });
  assert.deepEqual(results.map((item) => `${item.kind}:${item.id}`), ["deal:d1", "lead:l1"]);
  assert.equal(results[0].email, "dlamini@greenside.co.za");
  assert.equal(results[1].title, "Thandi Mokoena");
});

test("unscoped search needs two characters and fills in the school", () => {
  const input = { leads: [lead()], deals: [deal()], schools, schoolId: undefined };
  assert.deepEqual(searchDemoOpportunityOptions({ ...input, search: "g" }), []);
  const results = searchDemoOpportunityOptions({ ...input, search: "robotics" });
  assert.equal(results.length, 1);
  assert.equal(results[0].kind, "deal");
  assert.equal(results[0].schoolId, "s1");
  assert.equal(results[0].schoolName, "Greenside High");
  assert.deepEqual(
    searchDemoOpportunityOptions({ ...input, search: "", schoolId: "s3" }),
    [],
    "archived schools are not bookable",
  );
});

// Eagle House (30 Nov 2026): the lead was converted and its deal had no school, and no school of
// that name existed, so the picker hid it. It is now offered as "No school yet".
test("unscoped search offers a lead or deal whose school isn't in Schools yet", () => {
  const eagleLead = lead({ _id: "l9", schoolId: undefined, company: "Eagle house", name: "Charl Ludick",
    firstName: "Charl", lastName: "Ludick", status: "Converted" });
  const eagleDeal = deal({ _id: "d9", schoolId: undefined, account: "Eagle house", name: "Eagle house",
    sourceLeadId: "l9" });
  const results = searchDemoOpportunityOptions({
    leads: [eagleLead], deals: [eagleDeal], schools, search: "eagle house",
  });
  assert.deepEqual(results.map((item) => [item.kind, item.id, item.schoolId, item.accountName]), [
    ["deal", "d9", null, "Eagle house"],
  ], "converted lead stays hidden; its deal is offered without a school");
  assert.match(results[0].subtitle, /No school yet/);
  assert.deepEqual(
    searchDemoOpportunityOptions({ leads: [eagleLead], deals: [eagleDeal], schools, search: "", schoolId: "s1" }),
    [],
    "a school-scoped search still lists only that school's records",
  );
});

test("only records with no school link and no same-named school can be linked when booking", () => {
  assert.equal(canLinkUnmatchedRecord({ name: "Eagle house" }, schools), true);
  assert.equal(canLinkUnmatchedRecord({ name: "greenside high" }, schools), false, "named after an existing school");
  assert.equal(canLinkUnmatchedRecord({ name: "Old School" }, schools), true, "archived schools don't count");
  assert.equal(canLinkUnmatchedRecord({ schoolId: "s2", name: "Eagle house" }, schools), false, "already linked");
  assert.equal(canLinkUnmatchedRecord({ name: "Eagle house", sourceLeadSchoolId: "s2" }, schools), false);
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
