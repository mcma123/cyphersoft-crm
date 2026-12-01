import assert from "node:assert/strict";
import test from "node:test";
import {
  emailDocumentFromText,
  emailDocumentText,
  normalizeEmailContent,
  parseEmailDocument,
  personalizeEmailDocument,
  renderEmailBody,
  isSafeEmailLink,
  normalizeLinkInput,
  type EmailNode,
} from "../convex/emailDocument.lib.ts";

const doc = (...content: EmailNode[]) => JSON.stringify({ type: "doc", content });
const paragraph = (text: string): EmailNode => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});

test("legacy text loads as literal paragraphs and atomic merge fields", () => {
  const text = "Hi {{first_name}},\n\n<script>literal text</script>";
  const converted = emailDocumentFromText(text);
  assert.equal(emailDocumentText(converted), text);
  assert.equal(converted.content?.[0].content?.[1].type, "mergeField");
  assert.match(renderEmailBody(text, JSON.stringify(converted)), /&lt;script&gt;/);
});

test("formatting is rendered with email-compatible heading sizes, marks and alignment", () => {
  const formatted = doc({
    type: "heading",
    attrs: { level: 2, textAlign: "center" },
    content: [
      {
        type: "text",
        text: "News",
        marks: [{ type: "bold" }, { type: "italic" }, { type: "underline" }],
      },
    ],
  });
  const html = renderEmailBody("ignored", formatted);
  assert.match(html, /<h2 style="[^"]*font-size:22px;[^"]*text-align:center/);
  assert.match(html, /<u><em><strong>News<\/strong><\/em><\/u>/);
});

test("numbered and bulleted lists preserve line-separated plain text", () => {
  const list = doc(
    {
      type: "orderedList",
      attrs: { start: 3, type: null },
      content: [
        { type: "listItem", content: [paragraph("First")] },
        { type: "listItem", content: [paragraph("Second")] },
      ],
    },
    { type: "bulletList", content: [{ type: "listItem", content: [paragraph("Last")] }] },
  );
  assert.equal(normalizeEmailContent("", list).message, "First\nSecond\nLast");
  assert.match(renderEmailBody("", list), /<ol start="3"/);
  assert.match(renderEmailBody("", list), /list-style-type:disc/);
});

test("merge substitutions preserve formatting and escape recipient values", () => {
  const template = doc({
    type: "paragraph",
    content: [{ type: "mergeField", attrs: { token: "{{company}}" }, marks: [{ type: "bold" }] }],
  });
  const personalized = personalizeEmailDocument(template, (text) =>
    text.replace("{{company}}", '<img src=x onerror="attack"> & School'),
  );
  const html = renderEmailBody("", personalized);
  assert.match(html, /<strong>&lt;img src=x onerror=&quot;attack&quot;&gt; &amp; School<\/strong>/);
  assert.ok(!html.includes("<img"));
});

test("normalization derives plain text from the document rather than client text", () => {
  const formatted = doc(paragraph("Actual body"));
  assert.equal(
    normalizeEmailContent("Client supplied alternative", formatted).message,
    "Actual body",
  );
  assert.equal(normalizeEmailContent(" Plain text ").message, "Plain text");
  assert.equal(normalizeEmailContent(" Plain text ").messageDocument, undefined);
});

test("visible text limits exclude JSON markup and empty formatting cannot be sent", () => {
  assert.equal(normalizeEmailContent("", doc(paragraph("x".repeat(5000)))).message.length, 5000);
  assert.throws(() => normalizeEmailContent("", doc(paragraph("x".repeat(5001)))), /5,000/);
  assert.equal(
    normalizeEmailContent("", doc(paragraph("x".repeat(10000))), 10000).message.length,
    10000,
  );
  assert.throws(() => normalizeEmailContent("client", doc({ type: "paragraph" })), /required/);
});

test("valid links render escaped attributes", () => {
  const formatted = doc({
    type: "paragraph",
    content: [
      {
        type: "text",
        text: "Visit",
        marks: [
          {
            type: "link",
            attrs: {
              href: "https://example.com/?x=1&y=2",
              target: "_blank",
              class: null,
              rel: "noopener",
            },
          },
        ],
      },
    ],
  });
  assert.match(renderEmailBody("", formatted), /href="https:\/\/example.com\/\?x=1&amp;y=2"/);
});

test("unsafe link protocols and disguised schemes are rejected", () => {
  for (const href of [
    "javascript:alert(1)",
    "data:text/html,test",
    "file:///secret",
    " javaScript:alert(1)",
    "java\nscript:alert(1)",
    "//example.com",
  ]) {
    assert.equal(isSafeEmailLink(href), false);
    assert.throws(() =>
      parseEmailDocument(
        doc({
          type: "paragraph",
          content: [{ type: "text", text: "link", marks: [{ type: "link", attrs: { href } }] }],
        }),
      ),
    );
  }
  for (const href of ["https://example.com", "http://example.com", "mailto:person@example.com"])
    assert.equal(isSafeEmailLink(href), true);
});

test("untrusted tags, attributes, marks and malformed structures cannot enter delivery", () => {
  for (const node of [
    { type: "script", text: "alert(1)" },
    { type: "image", attrs: { src: "http://image" } },
    { ...paragraph("hello"), attrs: { onclick: "alert(1)" } },
    { type: "heading", attrs: { level: 6 } },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "hello", marks: [{ type: "color", attrs: { color: "red" } }] },
      ],
    },
    { type: "paragraph", content: [{ type: "paragraph" }] },
    { type: "mergeField", attrs: { token: "<script>" } },
  ] as EmailNode[])
    assert.throws(() => parseEmailDocument(doc(node)));
  for (const value of ["null", "[]", "{}", "invalid"])
    assert.throws(() => parseEmailDocument(value));
});

test("document byte, node and nesting limits are bounded", () => {
  assert.throws(() => parseEmailDocument(doc(paragraph("é".repeat(60000)))), /large/);
  assert.throws(
    () => parseEmailDocument(doc(...Array.from({ length: 2001 }, () => ({ type: "paragraph" })))),
    /Invalid/,
  );
  let node: EmailNode = paragraph("end");
  for (let i = 0; i < 8; i++)
    node = { type: "bulletList", content: [{ type: "listItem", content: [node] }] };
  assert.throws(() => parseEmailDocument(doc(node)), /Invalid/);
});

test("pasted links are cleaned before they are linked", () => {
  assert.equal(normalizeLinkInput("  https://supportyourschool.co.za/price  "), "https://supportyourschool.co.za/price");
  assert.equal(normalizeLinkInput("https://https://example.com/page"), "https://example.com/page");
  assert.equal(normalizeLinkInput("www.example.com"), "https://www.example.com");
  assert.equal(normalizeLinkInput("example.com/form?id=1"), "https://example.com/form?id=1");
  assert.equal(normalizeLinkInput("http://example.com"), "http://example.com");
  assert.equal(normalizeLinkInput("sales@example.com"), "mailto:sales@example.com");
  assert.equal(normalizeLinkInput("mailto:sales@example.com"), "mailto:sales@example.com");
  assert.equal(isSafeEmailLink(normalizeLinkInput("www.example.com")), true);
});
