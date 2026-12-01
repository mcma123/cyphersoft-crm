import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { writeFile, unlink } from "node:fs/promises";

// Run real Convex handlers against an in-memory DB; never contact a provider or deployment.
const bundle = await build({
  stdin: {
    contents: `
  export * from './convex/emailTemplates';
  export { prepareBulkEmail } from './convex/bulkEmails';
  export { prepareImmediateCampaign, recordImmediateEmailAttempt } from './convex/forecastEmails';
  export { renderEmailBody } from './convex/emailDocument.lib';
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
const artifact = new URL(`./.email-document-${process.pid}.mjs`, import.meta.url);
await writeFile(artifact, bundle.outputFiles[0].text);
let handlers;
try {
  handlers = await import(artifact.href);
} finally {
  await unlink(artifact);
}

const rich = (text) =>
  JSON.stringify({
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text, marks: [{ type: "bold" }] }],
      },
    ],
  });
function fixture() {
  const tables = {
    users: [{ _id: "actor", fullName: "Sender", profileKey: "admin", status: "active" }],
    user_email_settings: [
      { _id: "settings", userId: "actor", emailAddress: "sender@cyphersoft.co.za" },
    ],
    crm_email_templates: [],
    crm_bulk_emails: [],
    crm_bulk_email_messages: [],
    crm_email_attachments: [],
    audit_events: [],
    crm_forecast_email_suppressions: [],
    crm_forecast_email_activities: [],
    crm_forecast_email_templates: [],
    crm_forecast_email_campaigns: [],
    crm_forecast_email_recipient_snapshots: [],
    crm_leads: [
      {
        _id: "lead",
        name: "Person",
        company: "Organization",
        email: "person@example.com",
        firstName: "Person",
        lastName: "",
        status: "New",
      },
    ],
    crm_deals: [
      {
        _id: "deal",
        account: "Organization",
        contactName: "Person",
        contactEmail: "person@example.com",
        productId: "product",
        probability: 20,
        status: "On Track",
      },
    ],
    crm_products: [{ _id: "product", name: "Product" }],
  };
  let actorId = "actor";
  const db = {
    normalizeId: (_table, id) => id,
    async get(id) {
      return structuredClone(
        Object.values(tables)
          .flat()
          .find((row) => row._id === id) ?? null,
      );
    },
    async insert(table, data) {
      const id = `${table}-${tables[table].length + 1}`;
      tables[table].push({ ...structuredClone(data), _id: id, _creationTime: Date.now() });
      return id;
    },
    async patch(id, data) {
      const row = Object.values(tables)
        .flat()
        .find((row) => row._id === id);
      assert.ok(row);
      for (const [key, value] of Object.entries(data)) {
        if (value === undefined) delete row[key];
        else row[key] = structuredClone(value);
      }
    },
    query(table) {
      const filters = [];
      const results = () =>
        structuredClone(
          (tables[table] ?? []).filter((row) =>
            filters.every(([key, value]) => row[key] === value),
          ),
        );
      return {
        withIndex(_index, callback) {
          callback?.({
            eq(key, value) {
              filters.push([key, value]);
              return this;
            },
          });
          return this;
        },
        async collect() {
          return results();
        },
        async unique() {
          const rows = results();
          assert.ok(rows.length <= 1);
          return rows[0] ?? null;
        },
        async first() {
          return results()[0] ?? null;
        },
        order() {
          return this;
        },
        async take(count) {
          return results().slice(0, count);
        },
      };
    },
  };
  return {
    tables,
    ctx: { db, auth: { getUserIdentity: async () => ({ subject: actorId }) } },
    asUser(id) {
      actorId = id;
    },
  };
}
const bulkArgs = {
  actorUserId: "actor",
  module: "leads",
  requestKey: "request",
  ids: ["lead"],
  subject: "Subject",
  message: "untrusted plain alternative",
  messageDocument: rich("Original message"),
  attachmentIds: [],
};
const campaignArgs = {
  actorUserId: "actor",
  requestKey: "campaign",
  dealIds: ["deal"],
  templateSelections: [],
};
function forecastTemplate(f, document = rich("Hello {{company_name}}")) {
  f.tables.crm_forecast_email_templates.push({
    _id: "forecast-template",
    productId: "product",
    name: "Template",
    subject: "Subject",
    body: "Hello {{company_name}}",
    bodyDocument: document,
    active: true,
    updatedAt: "2026-01-01",
  });
}

test("template create/read/duplicate preserve formatting and derive authoritative plain text", async () => {
  const f = fixture();
  const bodyDocument = rich("Hello {{company}}");
  const created = await handlers.createTemplate._handler(f.ctx, {
    name: "Rich",
    subject: "Subject",
    body: "conflicting text",
    bodyDocument,
  });
  const loaded = await handlers.getTemplate._handler(f.ctx, created);
  assert.equal(loaded.body, "Hello {{company}}");
  assert.equal(loaded.bodyDocument, bodyDocument);
  const copied = await handlers.duplicateTemplate._handler(f.ctx, created);
  const duplicate = await handlers.getTemplate._handler(f.ctx, copied);
  assert.equal(duplicate.bodyDocument, bodyDocument);
  await handlers.updateTemplate._handler(f.ctx, {
    ...created,
    name: "Plain",
    subject: "Subject",
    body: "Legacy replacement",
  });
  assert.equal((await handlers.getTemplate._handler(f.ctx, created)).bodyDocument, undefined);
});

test("formatted templates retain owner access and reject malformed documents before writing", async () => {
  const f = fixture();
  await assert.rejects(
    handlers.createTemplate._handler(f.ctx, {
      name: "Bad",
      subject: "Subject",
      body: "Body",
      bodyDocument: '{"type":"doc","content":[{"type":"script"}]}',
    }),
  );
  assert.equal(f.tables.crm_email_templates.length, 0);
  const created = await handlers.createTemplate._handler(f.ctx, {
    name: "Private",
    subject: "Subject",
    body: "Body",
    bodyDocument: rich("Body"),
  });
  f.tables.users.push({ _id: "other", fullName: "Other", status: "active", profileKey: "admin" });
  f.asUser("other");
  assert.equal(await handlers.getTemplate._handler(f.ctx, created), null);
  await assert.rejects(
    handlers.updateTemplate._handler(f.ctx, {
      ...created,
      name: "Edit",
      subject: "Subject",
      body: "Body",
      bodyDocument: rich("Changed"),
    }),
  );
});

test("bulk preparation persists formatting and retries return original content and recipients", async () => {
  const f = fixture();
  const prepared = await handlers.prepareBulkEmail._handler(f.ctx, bulkArgs);
  assert.equal(prepared.message, "Original message");
  assert.equal(prepared.messageDocument, bulkArgs.messageDocument);
  assert.equal(f.tables.crm_bulk_emails[0].messageDocument, bulkArgs.messageDocument);
  // While the first run still holds its lease, a retry must not start a second sender.
  const concurrent = await handlers.prepareBulkEmail._handler(f.ctx, bulkArgs);
  assert.deepEqual(concurrent, { inProgress: true, bulkEmailId: prepared.bulkEmailId });
  // Once the lease has expired (an interrupted send), the retry resumes with the original content.
  f.tables.crm_bulk_emails[0].continuingUntil = new Date(Date.now() - 1000).toISOString();
  const retry = await handlers.prepareBulkEmail._handler(f.ctx, {
    ...bulkArgs,
    ids: ["different-lead"],
    messageDocument: rich("Changed message"),
  });
  assert.equal(retry.bulkEmailId, prepared.bulkEmailId);
  assert.equal(retry.messageDocument, prepared.messageDocument);
  assert.deepEqual(retry.recipients, prepared.recipients);
  assert.equal(f.tables.crm_bulk_emails.length, 1);
});

test("legacy bulk sends still prepare without a structured document", async () => {
  const f = fixture();
  const prepared = await handlers.prepareBulkEmail._handler(f.ctx, {
    ...bulkArgs,
    message: "Legacy body",
    messageDocument: undefined,
  });
  assert.equal(prepared.message, "Legacy body");
  assert.equal(prepared.messageDocument, undefined);
});

test("Forecast preparation personalizes formatting and snapshots survive template edits", async () => {
  const f = fixture();
  forecastTemplate(f);
  const prepared = await handlers.prepareImmediateCampaign._handler(f.ctx, campaignArgs);
  assert.match(
    handlers.renderEmailBody("", prepared.recipients[0].bodyDocument),
    /<strong>Hello Organization<\/strong>/,
  );
  assert.equal(f.tables.crm_forecast_email_recipient_snapshots.length, 1);
  f.tables.crm_forecast_email_templates[0].bodyDocument = rich("Changed {{company_name}}");
  const retry = await handlers.prepareImmediateCampaign._handler(f.ctx, campaignArgs);
  assert.equal(retry.recipients[0].bodyDocument, prepared.recipients[0].bodyDocument);
  f.tables.crm_forecast_email_suppressions.push({
    _id: "suppression",
    recipientEmail: "person@example.com",
    reason: "unsubscribed",
  });
  assert.equal(
    (await handlers.prepareImmediateCampaign._handler(f.ctx, campaignArgs)).recipients.length,
    0,
  );
});

test("Forecast snapshot retries exclude changed addresses and already attempted recipients", async () => {
  const f = fixture();
  forecastTemplate(f);
  await handlers.prepareImmediateCampaign._handler(f.ctx, campaignArgs);
  f.tables.crm_deals[0].contactEmail = "changed@example.com";
  assert.equal(
    (await handlers.prepareImmediateCampaign._handler(f.ctx, campaignArgs)).recipients.length,
    0,
  );
  f.tables.crm_deals[0].contactEmail = "person@example.com";
  f.tables.crm_forecast_email_activities.push({
    _id: "attempt",
    dealId: "deal",
    campaignId: f.tables.crm_forecast_email_campaigns[0]._id,
  });
  assert.equal(
    (await handlers.prepareImmediateCampaign._handler(f.ctx, campaignArgs)).recipients.length,
    0,
  );
});

test("large formatted campaigns keep snapshots in separate bounded records", async () => {
  const f = fixture();
  const document = JSON.stringify({
    type: "doc",
    content: Array.from({ length: 100 }, () => ({
      type: "paragraph",
      content: [{ type: "text", text: "x".repeat(80), marks: [{ type: "bold" }] }],
    })),
  });
  forecastTemplate(f, document);
  f.tables.crm_deals = Array.from({ length: 100 }, (_, index) => ({
    ...f.tables.crm_deals[0],
    _id: `deal-${index}`,
    contactEmail: `person${index}@example.com`,
  }));
  const prepared = await handlers.prepareImmediateCampaign._handler(f.ctx, {
    ...campaignArgs,
    dealIds: f.tables.crm_deals.map((deal) => deal._id),
  });
  assert.equal(prepared.recipients.length, 100);
  assert.equal(f.tables.crm_forecast_email_recipient_snapshots.length, 100);
  assert.ok(JSON.stringify(f.tables.crm_forecast_email_recipient_snapshots).length > 1_000_000);
  assert.ok(JSON.stringify(f.tables.crm_forecast_email_campaigns[0]).length < 1_000_000);
  assert.ok(
    f.tables.crm_forecast_email_recipient_snapshots.every(
      (row) => JSON.stringify(row).length < 1_000_000,
    ),
  );
});
