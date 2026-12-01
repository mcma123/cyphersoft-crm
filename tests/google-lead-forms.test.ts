import assert from "node:assert/strict";
import test from "node:test";
import {
  campaignNameQuery,
  hasLeadFormIdentity,
  leadFormDescription,
  leadFormNoteText,
  leadFormSubmissionQuery,
  mapLeadFormSubmission,
  nextSyncSince,
  parseSubmissionDateTime,
} from "../convex/googleLeadForms.lib.ts";

const campaign = "customers/9546506570/campaigns/24128209146";
const row = {
  leadFormSubmissionData: {
    id: "sub-1",
    campaign,
    submissionDateTime: "2026-10-16 08:45:34.239",
    leadFormSubmissionFields: [
      { fieldType: "FULL_NAME", fieldValue: "Tshanduko  van der Merwe" },
      { fieldType: "EMAIL", fieldValue: " Person@Organization.co.za " },
      { fieldType: "PHONE_NUMBER", fieldValue: "+27 82 123 4567" },
      { fieldType: "COMPANY_NAME", fieldValue: "Rankae primary organization" },
      { fieldType: "JOB_TITLE", fieldValue: "Educator" },
      { fieldType: "CITY", fieldValue: "Polokwane" },
      { fieldType: "REGION", fieldValue: "Limpopo" },
      { fieldType: "COUNTRY", fieldValue: "ZA" },
    ],
    customLeadFormSubmissionFields: [
      { questionText: "What product are you most interested in?", fieldValue: "Coding & Robotics Solutions" },
      { questionText: "Unanswered", fieldValue: "" },
    ],
  },
};

test("submission times are read in the Ads account time zone, with or without an offset", () => {
  assert.equal(parseSubmissionDateTime("2026-10-16 08:45:34.239", "Africa/Johannesburg"), "2026-10-16T06:45:34.239Z");
  assert.equal(parseSubmissionDateTime("2026-10-18 14:58:07.83", "Africa/Johannesburg"), "2026-10-18T12:58:07.830Z");
  assert.equal(parseSubmissionDateTime("2026-10-16 08:45:34+02:00"), "2026-10-16T06:45:34.000Z");
  assert.equal(parseSubmissionDateTime("yesterday"), "");
});

test("a submission maps names, contact, organization, title, address and custom answers", () => {
  const mapped = mapLeadFormSubmission(row, new Map([[campaign, "Campaign #1"]]), "Africa/Johannesburg");
  assert.ok(mapped);
  assert.equal(mapped.submissionId, "sub-1");
  assert.equal(mapped.firstName, "Tshanduko");
  assert.equal(mapped.lastName, "van der Merwe");
  assert.equal(mapped.email, "person@organization.co.za");
  assert.equal(mapped.phone, "+27 82 123 4567");
  assert.equal(mapped.company, "Rankae primary organization");
  assert.equal(mapped.title, "Educator");
  assert.equal(mapped.streetAddress, "Polokwane");
  assert.equal(mapped.state, "Limpopo");
  assert.equal(mapped.campaignName, "Campaign #1");
  assert.equal(mapped.submittedAt, "2026-10-16T06:45:34.239Z");
  assert.match(mapped.submittedLabel, /16 Oct 2026/);
  assert.deepEqual(mapped.answers, ["Country: ZA", "What product are you most interested in?: Coding & Robotics Solutions"]);
  assert.equal(mapLeadFormSubmission({ leadFormSubmissionData: {} }), null);
});

test("descriptions and duplicate notes carry the campaign, time and answers", () => {
  const mapped = mapLeadFormSubmission(row, new Map([[campaign, "Campaign #1"]]), "Africa/Johannesburg")!;
  const description = leadFormDescription(mapped);
  assert.match(description, /^Google Ads lead form · Campaign #1 · submitted 16 Oct 2026/);
  assert.match(description, /Coding & Robotics Solutions/);
  const note = leadFormNoteText(mapped);
  assert.match(note, /matched this lead by email or phone/);
  assert.match(note, /person@organization\.co\.za/);
});

test("identity requires a name, email, phone or company", () => {
  const empty = mapLeadFormSubmission({ leadFormSubmissionData: { id: "x", leadFormSubmissionFields: [] } })!;
  assert.equal(hasLeadFormIdentity(empty), false);
  assert.equal(hasLeadFormIdentity({ ...empty, phone: "0821234567" }), true);
});

test("the sync window starts 30 days back, then overlaps the newest processed submission by two days", () => {
  const now = new Date("2026-10-19T10:00:00.000Z");
  assert.equal(nextSyncSince(null, now), "2026-09-19 10:00:00");
  assert.equal(nextSyncSince("2026-10-18T12:58:07.830Z", now), "2026-10-16 12:58:07");
  assert.equal(nextSyncSince("2026-01-01T00:00:00.000Z", now), "2026-09-19 10:00:00");
  assert.match(leadFormSubmissionQuery("2026-10-16 12:58:07"), /FROM lead_form_submission_data WHERE .* >= '2026-10-16 12:58:07'/);
  assert.equal(campaignNameQuery(["customers/1/campaigns/2"]).endsWith("IN ('customers/1/campaigns/2')"), true);
});
