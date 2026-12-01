import assert from "node:assert/strict";
import test from "node:test";
import { leadFormDescription, leadFormNoteText } from "../convex/googleLeadForms.lib.ts";
import {
  canReadMetaLeads,
  mapMetaLead,
  META_LEAD_FORM_DATA_SOURCE,
  metaAnswerTarget,
  readableMetaAnswer,
  metaLeadFiltering,
  nextMetaSyncSince,
  parseMetaTime,
} from "../convex/metaLeadForms.lib.ts";

const ad = { id: "120200", name: "Term 4 lead ad", campaignName: "Organization fees campaign" };
const lead = {
  id: "lead-1",
  created_time: "2026-10-26T08:12:33+0000",
  form_id: "form-9",
  field_data: [
    { name: "full_name", values: ["Thandi  Mokoena Dlamini"] },
    { name: "email", values: ["Thandi@Organization.co.za"] },
    { name: "phone_number", values: ["+27 82 555 0101"] },
    { name: "company_name", values: ["Greenfield Primary"] },
    { name: "city", values: ["Pretoria"] },
    { name: "province", values: ["Gauteng"] },
    { name: "how_many_learners_do_you_have?", values: ["500+"] },
  ],
};

test("maps a Meta lead row onto the shared lead-form submission", () => {
  const submission = mapMetaLead(lead, ad);
  assert.ok(submission);
  assert.equal(submission.submissionId, "lead-1");
  assert.equal(submission.submittedAt, "2026-10-26T08:12:33.000Z");
  assert.equal(submission.submittedLabel, "26 Oct 2026, 10:12");
  assert.equal(submission.firstName, "Thandi");
  assert.equal(submission.lastName, "Mokoena Dlamini");
  assert.equal(submission.email, "thandi@organization.co.za");
  assert.equal(submission.phone, "+27 82 555 0101");
  assert.equal(submission.company, "Greenfield Primary");
  assert.equal(submission.streetAddress, "Pretoria");
  assert.equal(submission.state, "Gauteng");
  assert.equal(submission.campaignName, "Organization fees campaign");
  assert.deepEqual(submission.answers, ["Ad: Term 4 lead ad", "How many learners do you have?: 500+"]);
});

test("explicit first and last names win over full_name", () => {
  const submission = mapMetaLead({
    id: "lead-2",
    created_time: "2026-10-26T08:12:33+0000",
    field_data: [
      { name: "first_name", values: ["Sipho"] },
      { name: "last_name", values: ["Nkosi"] },
      { name: "full_name", values: ["Someone Else"] },
    ],
  }, null);
  assert.equal(submission?.firstName, "Sipho");
  assert.equal(submission?.lastName, "Nkosi");
});

test("rows without an id are ignored", () => {
  assert.equal(mapMetaLead({ field_data: [] }, ad), null);
});

test("Meta times with +0000 offsets parse", () => {
  assert.equal(parseMetaTime("2026-10-26T08:12:33+0200"), "2026-10-26T06:12:33.000Z");
  assert.equal(parseMetaTime("not a date"), "");
});

test("sync window: 30 days back first, then newest minus 2 days", () => {
  const now = new Date("2026-10-26T12:00:00Z");
  assert.equal(nextMetaSyncSince(null, now), Date.parse("2026-09-26T12:00:00Z") / 1000);
  assert.equal(nextMetaSyncSince("2026-10-25T12:00:00Z", now), Date.parse("2026-10-23T12:00:00Z") / 1000);
  assert.equal(nextMetaSyncSince("2026-01-01T00:00:00Z", now), Date.parse("2026-09-26T12:00:00Z") / 1000);
  assert.equal(metaLeadFiltering(100), '[{"field":"time_created","operator":"GREATER_THAN","value":100}]');
});

test("lead access needs leads_retrieval", () => {
  assert.equal(canReadMetaLeads(["ads_read"]), false);
  assert.equal(canReadMetaLeads(["ads_read", "leads_retrieval"]), true);
  assert.equal(canReadMetaLeads(undefined), false);
});

test("description and duplicate note name Meta as the source", () => {
  const submission = mapMetaLead(lead, ad)!;
  assert.match(leadFormDescription(submission, META_LEAD_FORM_DATA_SOURCE), /^Meta lead form · Organization fees campaign · submitted 26 Oct 2026/);
  assert.match(leadFormNoteText(submission, META_LEAD_FORM_DATA_SOURCE), /^Meta lead form submission \(Organization fees campaign\)/);
});

test("custom role, organization and province questions fill Title, Company and State", () => {
  const submission = mapMetaLead(
    {
      id: "lead-2",
      created_time: "2026-11-01T10:00:00+0000",
      field_data: [
        { name: "full_name", values: ["Sophie Carnegie"] },
        { name: "email", values: ["sophie@example.com"] },
        { name: "which_province_is_your_organization_located_in?", values: ["kwazulu-natal"] },
        { name: "what_role_do_you_fill_at_your_organization?", values: ["head_of_department_(hod)"] },
        { name: "what_is_the_name_of_your_organization?", values: ["Carnegie House"] },
        { name: "what_is_your_organization's_estimated_budget_for_coding_and_robotics?", values: ["r5,000_–_r10,000"] },
        { name: "what_would_you_like_your_organization's_app_to_help_with?", values: ["parent_communication_and_engagement", "tracking_teachers'_cptd_points"] },
      ],
    },
    ad,
  );
  assert.ok(submission);
  assert.equal(submission.title, "Head of Department (HOD)");
  assert.equal(submission.company, "Carnegie House");
  assert.equal(submission.state, "Kwazulu-natal");
  assert.deepEqual(submission.answers, [
    "Ad: Term 4 lead ad",
    "What is your organization's estimated budget for coding and robotics?: R5,000 – R10,000",
    "What would you like your organization's app to help with?: Parent communication and engagement, Tracking teachers' CPTD points",
  ]);
});

test("answer codes become readable text", () => {
  assert.equal(readableMetaAnswer("less_than_r5,000"), "Less than R5,000");
  assert.equal(readableMetaAnswer("next_academic_year"), "Next academic year");
  assert.equal(readableMetaAnswer("deputy_principal", true), "Deputy Principal");
  assert.equal(readableMetaAnswer("Primary Organization"), "Primary Organization");
  assert.equal(metaAnswerTarget("What is your role at the organization?"), "title");
  assert.equal(metaAnswerTarget("what_is_the_name_of_your_organization?"), "company");
  assert.equal(metaAnswerTarget("Which province is your organization located in?"), "state");
  assert.equal(metaAnswerTarget("Which age group are you looking to support?"), null);
});
