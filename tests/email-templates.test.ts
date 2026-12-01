import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Convex lib files import siblings without the `.ts` extension (the Convex tsconfig rejects it),
// so resolve extensionless relative specifiers under convex/ to their `.ts` files for this run.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("./") && !/\.[cm]?[jt]s$/.test(specifier) && context.parentURL?.includes("/convex/")) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const {
  MAX_TEMPLATE_NAME_LENGTH,
  MAX_TEMPLATES_PER_USER,
  SAMPLE_TEMPLATE_RECIPIENT,
  canManageSharedTemplates,
  copyTemplateName,
  findUnknownMergeFields,
  normalizeTemplateName,
  previewEmailTemplate,
  validateEmailTemplate,
} = await import("../convex/emailTemplates.lib.ts");

test("template names are trimmed, collapsed, and limited to 80 characters", () => {
  assert.deepEqual(normalizeTemplateName("  Term   one\n follow-up  "), { ok: true, name: "Term one follow-up" });
  assert.equal(normalizeTemplateName("   ").ok, false);
  assert.equal(normalizeTemplateName("a".repeat(MAX_TEMPLATE_NAME_LENGTH)).ok, true);
  assert.equal(normalizeTemplateName("a".repeat(MAX_TEMPLATE_NAME_LENGTH + 1)).ok, false);
  assert.equal(MAX_TEMPLATES_PER_USER, 100);
});

test("duplicate names stay within the name limit", () => {
  assert.equal(copyTemplateName("Welcome"), "Copy of Welcome");
  assert.ok(copyTemplateName("x".repeat(80)).length <= MAX_TEMPLATE_NAME_LENGTH);
});

test("unknown merge fields are found and rejected", () => {
  assert.deepEqual(findUnknownMergeFields("Hi {{first_name}} from {{ Company }} and {{sender_name}}"), []);
  assert.deepEqual(findUnknownMergeFields("Hi {{firstname}}, {{organization}} {{organization}} {{ }}"), [
    "{{firstname}}",
    "{{organization}}",
    "{{ }}",
  ]);
  const result = validateEmailTemplate({ name: "Intro", subject: "Hello {{surname}}", body: "Hi {{first_name}}" });
  assert.equal(result.ok, false);
  assert.match(result.ok ? "" : result.error, /\{\{surname\}\}/);
});

test("subject and body follow bulk email limits", () => {
  const valid = validateEmailTemplate({ name: " Intro ", subject: "Hello\n{{company}}", body: "  Hi {{first_name}}  " });
  assert.deepEqual(valid, { ok: true, name: "Intro", subject: "Hello {{company}}", body: "Hi {{first_name}}" });
  assert.equal(validateEmailTemplate({ name: "", subject: "S", body: "B" }).ok, false);
  assert.equal(validateEmailTemplate({ name: "N", subject: " ", body: "B" }).ok, false);
  assert.equal(validateEmailTemplate({ name: "N", subject: "S", body: " " }).ok, false);
  assert.equal(validateEmailTemplate({ name: "N", subject: "s".repeat(201), body: "B" }).ok, false);
  assert.equal(validateEmailTemplate({ name: "N", subject: "S", body: "b".repeat(5001) }).ok, false);
  assert.equal(validateEmailTemplate({ name: "N", subject: "s".repeat(200), body: "b".repeat(5000) }).ok, true);
});

test("preview renders merge fields with the sample recipient and sender", () => {
  const preview = previewEmailTemplate(
    { subject: "News for {{company}}", body: "Hi {{first_name}} ({{name}}),\n\nKind regards\n{{sender_name}}" },
    "Sipho Dube",
  );
  assert.equal(preview.subject, `News for ${SAMPLE_TEMPLATE_RECIPIENT.company}`);
  assert.equal(
    preview.body,
    `Hi ${SAMPLE_TEMPLATE_RECIPIENT.firstName} (${SAMPLE_TEMPLATE_RECIPIENT.name}),\n\nKind regards\nSipho Dube`,
  );
});

test("only sales managers and admins manage shared templates", () => {
  assert.equal(canManageSharedTemplates("sales_manager"), true);
  assert.equal(canManageSharedTemplates("admin"), true);
  for (const profile of ["sales_only", "sales_plus_development", "product_stock_manager", "", undefined]) {
    assert.equal(canManageSharedTemplates(profile), false);
  }
});


test("formatted preview personalizes atomic merge fields without losing marks", () => {
  const bodyDocument = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "mergeField", attrs: { token: "{{sender_name}}" }, marks: [{ type: "bold" }] }] }] });
  const preview = previewEmailTemplate({ subject: "Hello", body: "{{sender_name}}", bodyDocument }, "Sender & Co");
  const rendered = JSON.parse(preview.bodyDocument);
  assert.equal(preview.body, "Sender & Co");
  assert.equal(rendered.content[0].content[0].text, "Sender & Co");
  assert.deepEqual(rendered.content[0].content[0].marks, [{ type: "bold" }]);
});
