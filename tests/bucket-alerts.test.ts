import assert from "node:assert/strict";
import test from "node:test";
import {
  BUCKET_ALERT_MAX_LISTED,
  bucketAlertSourceRef,
  buildBucketAlertEmail,
  buildDailyDigestEmail,
} from "../convex/bucketAlerts.lib.ts";
import { isLeadReengagement, reengagedLeadStatus } from "../convex/leadFormReengage.lib.ts";

const lead = (id: string, name = "Jane Doe", organization = "Bryanston Logistics", campaign = "Acme – Payroll") => ({
  id,
  name,
  organization,
  campaign,
});

test("a single new lead is named in the subject and linked directly", () => {
  const email = buildBucketAlertEmail({
    leads: [lead("lead1")],
    sourceLabel: "Meta lead form",
    bucketTotal: 42,
    bucketName: "bucket",
    appUrl: "https://crm.example.com/",
  });
  assert.equal(email.subject, "New lead in the bucket: Jane Doe · Bryanston Logistics (Meta lead form)");
  assert.match(email.text, /A new lead has come in from a Meta lead form/);
  assert.match(email.text, /Jane Doe · Bryanston Logistics \(Acme – Payroll\)/);
  assert.match(email.text, /https:\/\/crm\.example\.com\/leads\?lead=lead1/);
  assert.match(email.text, /now 42 leads in the bucket/);
  assert.match(email.text, /Lead Owner = bucket/);
  assert.match(email.text, /Open Leads: https:\/\/crm\.example\.com\/leads$/);
  assert.match(email.html, /href="https:\/\/crm\.example\.com\/leads\?lead=lead1"/);
});

test("several leads from Google Ads are counted and listed", () => {
  const email = buildBucketAlertEmail({
    leads: [lead("a"), lead("b", "Sam", "", "")],
    sourceLabel: "Google Ads lead form",
    bucketTotal: 1,
    bucketName: "bucket",
    appUrl: null,
  });
  assert.equal(email.subject, "2 new leads in the bucket (Google Ads lead form)");
  assert.match(email.text, /2 new leads have come in from a Google Ads lead form/);
  assert.match(email.text, /- Sam$/m);
  assert.match(email.text, /now 1 lead in the bucket/);
  assert.doesNotMatch(email.text, /Open Leads|https:/);
});

test("a catch-up of 79 leads lists every one", () => {
  const leads = Array.from({ length: 79 }, (_, index) => lead(`c${index}`));
  const email = buildBucketAlertEmail({ leads, sourceLabel: "Meta lead form", bucketTotal: 282, bucketName: "bucket", appUrl: null });
  assert.equal(email.subject, "79 new leads in the bucket (Meta lead form)");
  assert.equal(email.text.match(/^- /gm)?.length, 79);
  assert.doesNotMatch(email.text, /more lead/);
});

test("a big batch lists the first leads and counts the rest", () => {
  const leads = Array.from({ length: BUCKET_ALERT_MAX_LISTED + 3 }, (_, index) => lead(`l${index}`));
  const email = buildBucketAlertEmail({ leads, sourceLabel: "Meta lead form", bucketTotal: 50, bucketName: "bucket", appUrl: null });
  assert.match(email.subject, new RegExp(`^${leads.length} new leads`));
  assert.match(email.text, /and 3 more leads/);
});

test("names from the lead form are escaped in the HTML", () => {
  const email = buildBucketAlertEmail({
    leads: [lead("x", "<b>Eve</b>", "A & B")],
    sourceLabel: "Meta lead form",
    bucketTotal: 1,
    bucketName: "bucket",
    appUrl: null,
  });
  assert.match(email.html, /&lt;b&gt;Eve&lt;\/b&gt; · A &amp; B/);
  assert.doesNotMatch(email.html, /<b>Eve/);
});

test("each recipient of each alert has its own log reference", () => {
  assert.equal(bucketAlertSourceRef("2026-10-26T19:00:00.000Z:l1", "u1"), "bucket_alert:2026-10-26T19:00:00.000Z:l1:u1");
});

test("a returning lead from a new campaign is named with its owner", () => {
  const email = buildBucketAlertEmail({
    leads: [{ ...lead("r1", "Francois Dorfling", "Sakhile Holdings", "Acme – Cloud Backup Bundle – November 2026"), returningOwner: "Tubs" }],
    sourceLabel: "Meta lead form",
    bucketTotal: 12,
    bucketName: "bucket",
    appUrl: "https://crm.example.com",
  });
  assert.equal(email.subject, "Returning lead from a new campaign: Francois Dorfling · Sakhile Holdings (Meta lead form)");
  assert.doesNotMatch(email.text, /waiting in the bucket\./);
  assert.match(email.text, /A lead we already had has come back through a new campaign/);
  assert.match(email.text, /marked New again/);
  assert.match(email.text, /Francois Dorfling · Sakhile Holdings \(Acme – Cloud Backup Bundle – November 2026, owner: Tubs\)/);
  assert.match(email.html, /owner: Tubs/);
});

test("new and returning leads are listed in separate sections", () => {
  const email = buildBucketAlertEmail({
    leads: [lead("n1", "New Person"), { ...lead("r1", "Old Person"), returningOwner: "Michael" }, { ...lead("r2", "Other Person"), returningOwner: "Tubs" }],
    sourceLabel: "Google Ads lead form",
    bucketTotal: 3,
    bucketName: "bucket",
    appUrl: null,
  });
  assert.equal(email.subject, "1 new lead and 2 returning leads (Google Ads lead form)");
  const newSection = email.text.indexOf("A new lead has");
  const returningSection = email.text.indexOf("2 leads we already had have");
  assert.ok(newSection >= 0 && returningSection > newSection);
  assert.ok(email.text.indexOf("New Person") < returningSection);
  assert.ok(email.text.indexOf("Old Person") > returningSection);
});

test("re-engagement needs a campaign the lead has not come in through before", () => {
  assert.equal(isLeadReengagement([], "Acme – Payroll"), true);
  assert.equal(isLeadReengagement(["Acme – Apps"], "Acme – Payroll"), true);
  assert.equal(isLeadReengagement(["Acme – Apps", " acme –  payroll "], "Acme – Payroll"), false);
  assert.equal(isLeadReengagement([undefined], ""), false);
  assert.equal(reengagedLeadStatus("Disqualified"), "New");
  assert.equal(reengagedLeadStatus("Qualified"), "New");
  assert.equal(reengagedLeadStatus("Converted"), "Converted");
});

test("the daily summary groups new leads by lead form, then returning leads", () => {
  const email = buildDailyDigestEmail({
    leads: [
      { ...lead("m1", "Moses Africa Thekhwe", "", "Acme – Payroll Suite – Leads"), sourceLabel: "Meta lead form" },
      { ...lead("m2", "Simanga Dlamini", "Dundee Engineering", "Acme – Cloud Backup Bundle – November 2026"), sourceLabel: "Meta lead form" },
      { ...lead("g1", "Gcinile Nxumalo", "Myekeni Traders", "Acme - Payroll - Search"), sourceLabel: "Google Ads lead form" },
      { ...lead("r1", "Francois Dorfling", "Sakhile Holdings", "Acme – Cloud Backup Bundle – November 2026"), sourceLabel: "Meta lead form", returningOwner: "Tubs" },
    ],
    bucketTotal: 90,
    bucketName: "bucket",
    appUrl: "https://crm.example.com",
  });
  assert.ok(email);
  assert.equal(email.subject, "Daily new leads: 3 new leads and 1 returning lead (Meta lead form, Google Ads lead form)");
  const meta = email.text.indexOf("2 new leads have come in from a Meta lead form and are waiting in the bucket.");
  const google = email.text.indexOf("A new lead has come in from a Google Ads lead form and is waiting in the bucket.");
  const returning = email.text.indexOf("A lead we already had has come back through a new campaign.");
  assert.ok(meta >= 0 && google > meta && returning > google);
  assert.match(email.text, /- Simanga Dlamini · Dundee Engineering \(Acme – Cloud Backup Bundle – November 2026\)/);
  assert.match(email.text, /Francois Dorfling · Sakhile Holdings \(Acme – Cloud Backup Bundle – November 2026, owner: Tubs\)/);
  assert.match(email.text, /now 90 leads in the bucket/);
  assert.match(email.html, /href="https:\/\/crm\.example\.com\/leads\?lead=m1"/);
});

test("no queued leads means no daily email", () => {
  assert.equal(buildDailyDigestEmail({ leads: [], bucketTotal: 5, bucketName: "bucket", appUrl: null }), null);
});
