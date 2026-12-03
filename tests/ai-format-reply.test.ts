import assert from "node:assert/strict";
import test from "node:test";
import { parseInline, parseReply, safeHref } from "../src/features/assistant/domain/format-reply.ts";

test("only CRM paths and https links are allowed", () => {
  assert.deepEqual(safeHref("/leads?lead=abc123"), { href: "/leads?lead=abc123", internal: true });
  assert.deepEqual(safeHref("https://meet.google.com/abc"), { href: "https://meet.google.com/abc", internal: false });
  assert.equal(safeHref("javascript:alert(1)"), null);
  assert.equal(safeHref("//evil.example.com"), null);
  assert.equal(safeHref("http://insecure.example.com"), null);
  assert.equal(safeHref("data:text/html,hi"), null);
});

test("markdown links with unsafe targets become plain text", () => {
  const unsafe = parseInline("[click](javascript:alert(1))");
  assert.equal(unsafe.some((segment) => segment.kind === "link"), false);
  assert.equal(unsafe.map((segment) => segment.text).join(""), "click)");
  assert.deepEqual(parseInline("[Open lead](/leads?lead=k1)"), [
    { kind: "link", text: "Open lead", href: "/leads?lead=k1", internal: true },
  ]);
});

test("bold, bare record paths and https URLs", () => {
  assert.deepEqual(parseInline("**Acme** created"), [
    { kind: "bold", text: "Acme" },
    { kind: "text", text: " created" },
  ]);
  assert.deepEqual(parseInline("See /tasks?task=t1 now"), [
    { kind: "text", text: "See " },
    { kind: "link", text: "Open", href: "/tasks?task=t1", internal: true },
    { kind: "text", text: " now" },
  ]);
  // A bare path without a record parameter stays text (avoids linking every "/" in prose).
  assert.deepEqual(parseInline("yes/no"), [{ kind: "text", text: "yes/no" }]);
});

test("paragraphs and lists", () => {
  const blocks = parseReply("Done.\n\n- First\n- **Second**\n\n1. One\n2. Two\nAfter");
  assert.equal(blocks.length, 4);
  assert.equal(blocks[0].kind, "paragraph");
  assert.deepEqual(blocks[1], {
    kind: "list",
    ordered: false,
    items: [[{ kind: "text", text: "First" }], [{ kind: "bold", text: "Second" }]],
  });
  assert.equal(blocks[2].kind === "list" && blocks[2].ordered, true);
  assert.equal(blocks[3].kind, "paragraph");
});

test("headings are shown as plain lines and HTML stays text", () => {
  const blocks = parseReply("## Steps\n<img src=x onerror=alert(1)>");
  assert.deepEqual(blocks, [
    {
      kind: "paragraph",
      segments: [{ kind: "text", text: "Steps <img src=x onerror=alert(1)>" }],
    },
  ]);
});

test("backtick code: record links become links, other code stays code", () => {
  assert.deepEqual(parseInline("open it at `/tasks?task=s17` and set the time"), [
    { kind: "text", text: "open it at " },
    { kind: "link", text: "Open", href: "/tasks?task=s17", internal: true },
    { kind: "text", text: " and set the time" },
  ]);
  assert.deepEqual(parseInline("use `dueTime` here"), [
    { kind: "text", text: "use " },
    { kind: "code", text: "dueTime" },
    { kind: "text", text: " here" },
  ]);
  assert.equal(parseInline("`javascript:alert(1)`").some((segment) => segment.kind === "link"), false);
});
