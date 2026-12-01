import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { writeFile, unlink } from "node:fs/promises";
import { getFunctionName } from "convex/server";
const result = await build({
  stdin: {
    contents: `
  export { logDealActivity, getDealActivityHistory } from './convex/deals';
  export * from './convex/demoConfirmations';
  export { sendConfirmation } from './convex/demoConfirmationEmails';
  export { listCalendarEvents } from './convex/calendar';
`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  packages: "external",
  logLevel: "silent",
});
const artifact = new URL(`./.deal-demo-confirmation-${process.pid}.mjs`, import.meta.url);
await writeFile(artifact, result.outputFiles[0].text);
let h;
try {
  h = await import(artifact.href);
} finally {
  await unlink(artifact);
}
function fixture() {
  const lead = {
    _id: "lead",
    name: "Prospect",
    company: "Organization",
    email: "person@example.com",
    notes: [],
    status: "New",
    value: 0,
    primaryOpportunityId: "deal",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
  const deal = {
    _id: "deal",
    name: "Organization",
    account: "Organization",
    contactName: "Prospect",
    contactEmail: lead.email,
    ownerName: "Actor",
    followUpDate: "",
    nextAction: "",
    sourceLeadId: "lead",
    probability: 50,
    stage: "Quote Sent",
    status: "On Track",
    value: 0,
    productId: "",
    quantity: 1,
    updatedAt: lead.updatedAt,
  };
  const tables = {
    users: [{ _id: "actor", fullName: "Actor", profileKey: "admin", status: "active" }],
    crm_leads: [lead],
    crm_deals: [deal, { ...deal, _id: "secondary", probability: 20 }],
    audit_events: [],
    workspace_settings: [{ _id: "settings", timeZone: "Africa/Johannesburg" }],
    crm_quotes: [],
    crm_invoices: [],
    crm_quote_items: [],
    crm_forecast_notes: [],
    crm_lead_activity_entries: [],
    crm_deal_activity_entries: [],
    crm_forecast_email_activities: [],
  };
  const writes = [];
  const db = {
    normalizeId(_table, id) {
      return id;
    },
    async get(id) {
      const row = Object.values(tables)
        .flat()
        .find((r) => r._id === id);
      return row ? structuredClone(row) : null;
    },
    async patch(id, data) {
      const row = Object.values(tables)
        .flat()
        .find((r) => r._id === id);
      assert.ok(row, id);
      Object.assign(row, data);
      writes.push({ id, data });
    },
    async insert(table, data) {
      const id = `${table}-${tables[table].length}`;
      tables[table].push({ _id: id, ...data });
      return id;
    },
    query(table) {
      const conditions = [];
      const rows = () =>
        structuredClone(tables[table].filter((r) => conditions.every(([k, v]) => r[k] === v)));
      return {
        withIndex(_name, fn) {
          const index = {
            eq(key, value) {
              conditions.push([key, value]);
              return index;
            },
          };
          fn(index);
          return this;
        },
        order() {
          return this;
        },
        async collect() {
          return rows();
        },
        async take(n) {
          return rows().slice(0, n);
        },
        async first() {
          return rows()[0] ?? null;
        },
        async unique() {
          return rows()[0] ?? null;
        },
        async paginate({ cursor, numItems }) {
          const start = Number(cursor ?? 0),
            all = rows();
          return {
            page: all.slice(start, start + numItems),
            continueCursor: String(start + numItems),
            isDone: start + numItems >= all.length,
          };
        },
      };
    },
  };
  return {
    ctx: {
      db,
      auth: {
        async getUserIdentity() {
          return { subject: "actor" };
        },
      },
    },
    tables,
    writes,
    lead,
    deal,
  };
}
function bookingFixture() {
  const f = fixture();
  f.tables.users[0].profileKey = "sales_only";
  f.deal.organizationId = "organization";
  f.lead.phone = "";
  f.tables.crm_organizations = [{ _id: "organization", name: "Organization", website: "", ownerUserId: "actor" }];
  f.tables.user_email_settings = [
    { _id: "sender", userId: "actor", emailAddress: "actor@cyphersoft.co.za" },
  ];
  for (const name of [
    "crm_forecast_email_suppressions",
    "crm_demos",
    "crm_activity_logs",
    "crm_deal_activity_entries",
    "crm_calendar_events",
    "crm_tasks",
    "crm_contacts",
  ])
    f.tables[name] = [];
  const jobs = [];
  f.ctx.scheduler = {
    async runAfter(delay, reference, args) {
      jobs.push({ delay, name: getFunctionName(reference), args });
      return `job-${jobs.length}`;
    },
  };
  f.ctx.runMutation = async (ref, args) =>
    h[getFunctionName(ref).split(":")[1]]._handler(f.ctx, args);
  return { ...f, jobs };
}
const args = {
  dealId: "deal",
  submissionKey: "booking-1",
  callsMade: 2,
  demosGiven: 0,
  note: "Booked a demo",
  demoBooking: {
    scheduledDate: "2099-10-08",
    scheduledTime: "11:40",
    type: "Online",
    productLabel: "Workbook",
  },
};

test("booking is projected once in Calendar, counted once and queues confirmation atomically", async () => {
  const { ctx, tables, jobs } = bookingFixture();
  const saved = await h.logDealActivity._handler(ctx, args);
  assert.equal(tables.crm_demos.length, 1);
  const demo = tables.crm_demos[0];
  assert.equal(demo.sourceDealId, "deal");
  assert.equal(demo.sourceLeadId, undefined);
  assert.equal(demo.scheduledAt, "2099-10-08T09:40:00.000Z");
  assert.equal(demo.confirmationEmail.status, "pending");
  assert.equal(demo.confirmationEmail.recipientEmail, "person@example.com");
  assert.match(demo.confirmationEmail.message, /11:40 \(Africa\/Johannesburg\)/);
  assert.match(demo.confirmationEmail.message, /Workbook/);
  assert.equal(demo.confirmationEmail.senderEmail, "actor@cyphersoft.co.za");
  assert.equal(jobs.filter((j) => j.name === "demoConfirmationEmails:sendConfirmation").length, 1);
  const replay = await h.logDealActivity._handler(ctx, args);
  assert.equal(replay.scheduledDemoId, saved.scheduledDemoId);
  assert.equal(tables.crm_demos.length, 1);
  assert.equal(tables.crm_deal_activity_entries.length, 1);
  assert.equal(tables.crm_activity_logs[0].demosBooked, 1);
  assert.equal(tables.crm_activity_logs[0].callsMade, 2);
  assert.equal(jobs.length, 1);
  const calendar = await h.listCalendarEvents._handler(ctx, { sourceType: "demo" });
  assert.equal(calendar.events.length, 1);
  assert.equal(calendar.events[0].sourceId, demo._id);
  assert.equal(calendar.events[0].startAt, demo.scheduledAt);
  const history = await h.getDealActivityHistory._handler(ctx, { dealId: "deal" });
  assert.equal(history.entries[0].confirmationEmail.status, "pending");
});
test("invalid recipient, missing sender, or suppression still book the demo without a confirmation", async () => {
  for (const scenario of ["recipient", "sender", "suppressed"]) {
    const { ctx, tables, lead, jobs } = bookingFixture();
    if (scenario === "recipient") lead.email = "invalid";
    if (scenario === "sender") tables.user_email_settings = [];
    if (scenario === "suppressed")
      tables.crm_forecast_email_suppressions.push({
        recipientEmail: lead.email,
        reason: "unsubscribed",
      });
    const result = await h.logDealActivity._handler(ctx, args);
    assert.ok(result.confirmationSkippedReason, scenario);
    assert.equal(tables.crm_demos.length, 1);
    assert.equal(tables.crm_demos[0].confirmationEmail, undefined);
    assert.equal(tables.crm_activity_logs[0].demosBooked, 1);
    assert.equal(jobs.length, 0);
  }
});
test("ordinary activity does not require email or create a demo", async () => {
  const { ctx, tables, jobs } = bookingFixture();
  tables.user_email_settings = [];
  await h.logDealActivity._handler(ctx, {
    dealId: "deal",
    callsMade: 1,
    demosGiven: 0,
    note: "Called",
  });
  assert.equal(tables.crm_activity_logs[0].callsMade, 1);
  assert.equal(tables.crm_demos.length, 0);
  assert.equal(jobs.length, 0);
});
test("claims exclude concurrent delivery, successful acceptance is replay-safe and refreshes real contact", async () => {
  const { ctx, tables, deal } = bookingFixture();
  await h.logDealActivity._handler(ctx, args);
  const demo = tables.crm_demos[0];
  const claimed = await h.claimConfirmation._handler(ctx, { demoId: demo._id });
  assert.ok(claimed);
  assert.equal(await h.claimConfirmation._handler(ctx, { demoId: demo._id }), null);
  const finish = { demoId: demo._id, claimedAt: claimed.claimedAt, providerEmailId: "accepted-1" };
  await h.finishConfirmation._handler(ctx, finish);
  const last = deal.lastContactedAt;
  assert.ok(last);
  assert.equal(demo.confirmationEmail.status, "sent");
  await h.finishConfirmation._handler(ctx, finish);
  assert.equal(deal.lastContactedAt, last);
  assert.equal(tables.audit_events.filter((e) => e.eventType === "deal.email_sent").length, 1);
  assert.equal((await h.retryConfirmation._handler(ctx, { demoId: demo._id })).queued, false);
});
test("failed sends keep bookings and retries only queue email; retry permissions are enforced", async () => {
  const { ctx, tables, deal } = bookingFixture();
  await h.logDealActivity._handler(ctx, args);
  const demo = tables.crm_demos[0];
  const claim = await h.claimConfirmation._handler(ctx, { demoId: demo._id });
  const last = deal.lastActivityAt;
  const contactBefore = deal.lastContactedAt;
  await h.finishConfirmation._handler(ctx, {
    demoId: demo._id,
    claimedAt: claim.claimedAt,
    error: "Provider unavailable",
  });
  assert.equal(demo.status, "Scheduled");
  assert.equal(demo.confirmationEmail.status, "failed");
  assert.equal(deal.lastActivityAt, last);
  assert.equal(deal.lastContactedAt, contactBefore);
  assert.equal((await h.retryConfirmation._handler(ctx, { demoId: demo._id })).queued, true);
  assert.equal((await h.retryConfirmation._handler(ctx, { demoId: demo._id })).queued, false);
  assert.equal(tables.crm_demos.length, 1);
  assert.equal(tables.crm_activity_logs[0].demosBooked, 1);
  demo.confirmationEmail.status = "failed";
  demo.createdByUserId = "someone-else";
  await assert.rejects(() => h.retryConfirmation._handler(ctx, { demoId: demo._id }), /your own/);
  tables.users[0].profileKey = "product_stock_manager";
  await assert.rejects(() => h.retryConfirmation._handler(ctx, { demoId: demo._id }), /permission/);
});
test("cancelled or changed schedules are not mailed; abandoned delivery becomes retryable", async () => {
  for (const changed of ["cancelled", "rescheduled"]) {
    const { ctx, tables } = bookingFixture();
    await h.logDealActivity._handler(ctx, args);
    const demo = tables.crm_demos[0];
    if (changed === "cancelled") demo.status = "Cancelled";
    else demo.scheduledAt = "2099-10-09T09:40:00Z";
    assert.equal(await h.claimConfirmation._handler(ctx, { demoId: demo._id }), null);
    assert.equal(demo.confirmationEmail.status, "failed");
  }
  const { ctx, tables } = bookingFixture();
  await h.logDealActivity._handler(ctx, args);
  const demo = tables.crm_demos[0],
    claim = await h.claimConfirmation._handler(ctx, { demoId: demo._id });
  await h.expireConfirmation._handler(ctx, { demoId: demo._id, claimedAt: claim.claimedAt });
  assert.equal(demo.confirmationEmail.status, "failed");
});
test("email action sends the stored details and uses the same provider key on retry", async () => {
  const { ctx, tables } = bookingFixture();
  await h.logDealActivity._handler(ctx, args);
  const demo = tables.crm_demos[0];
  const originalFetch = globalThis.fetch,
    oldKey = process.env.RESEND_API_KEY,
    oldMode = process.env.RESEND_TEST_MODE;
  const calls = [];
  let fail = true;
  process.env.RESEND_API_KEY = "test_demo_key";
  process.env.RESEND_TEST_MODE = "false";
  globalThis.fetch = async (url, options) => {
    calls.push({
      url: String(url),
      body: JSON.parse(options.body),
      key: new Headers(options.headers).get("idempotency-key"),
    });
    return new Response(
      JSON.stringify(
        fail ? { name: "application_error", message: "Temporary failure" } : { id: "email-1" },
      ),
      { status: fail ? 500 : 200, headers: { "content-type": "application/json" } },
    );
  };
  try {
    await h.sendConfirmation._handler(ctx, { demoId: demo._id });
    assert.equal(demo.confirmationEmail.status, "failed");
    await h.retryConfirmation._handler(ctx, { demoId: demo._id });
    fail = false;
    await h.sendConfirmation._handler(ctx, { demoId: demo._id });
    assert.equal(demo.confirmationEmail.status, "sent");
    assert.equal(calls[0].key, calls[1].key);
    assert.ok(calls[0].key);
    assert.equal(calls[1].body.to, "person@example.com");
    assert.equal(calls[1].body.reply_to, "actor@cyphersoft.co.za");
    await h.sendConfirmation._handler(ctx, { demoId: demo._id });
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = oldKey;
    if (oldMode === undefined) delete process.env.RESEND_TEST_MODE;
    else process.env.RESEND_TEST_MODE = oldMode;
  }
});

test("queued confirmations recheck active sender and suppression before delivery", async () => {
  for (const invalid of ["sender", "recipient"]) {
    const { ctx, tables, deal } = bookingFixture();
    await h.logDealActivity._handler(ctx, args);
    const demo = tables.crm_demos[0], previousContact = deal.lastContactedAt;
    if (invalid === "sender") tables.users[0].status = "inactive";
    else tables.crm_forecast_email_suppressions.push({ recipientEmail: "person@example.com", reason: "unsubscribed" });
    assert.equal(await h.claimConfirmation._handler(ctx, { demoId: demo._id }), null);
    assert.equal(demo.confirmationEmail.status, "failed");
    assert.equal(deal.lastContactedAt, previousContact);
  }
});
