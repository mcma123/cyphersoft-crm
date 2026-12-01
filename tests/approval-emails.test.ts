import assert from "node:assert/strict";
import test from "node:test";
import {
  APPROVAL_EVENTS,
  approvalEventGoesToManagers,
  approvalPath,
  approvalSourceRef,
  buildApprovalEmail,
} from "../convex/approvalEmails.lib.ts";
import { quoteNotificationSearch } from "../src/features/quotes/application/quote-notification-navigation.ts";

const quote = { id: "q1", number: "QT0091", organization: "Rosebank High", totalZar: 12500 };

test("requests go to managers, outcomes go back to the salesperson", () => {
  assert.deepEqual(
    APPROVAL_EVENTS.filter(approvalEventGoesToManagers),
    ["review_requested", "conversion_requested"],
  );
});

test("an approval request names the salesperson, the quote, and links to the review queue", () => {
  const email = buildApprovalEmail("review_requested", {
    actorName: "Tubs",
    quotes: [quote],
    appUrl: "https://crm.example.com/",
  });
  assert.match(email.subject, /^Approval needed: QT0091 · Rosebank High · R /);
  assert.match(email.text, /Tubs sent a quote for your approval\./);
  assert.match(email.text, /https:\/\/crm\.example\.com\/quotes\?section=items&quote=q1/);
  assert.match(email.html, /Review in the CRM/);
});

test("a batch lists every quote in one email", () => {
  const email = buildApprovalEmail("review_requested", {
    actorName: "Tubs",
    quotes: [quote, { id: "q2", number: "QT0092", organization: "Parktown Boys", totalZar: 800 }],
    appUrl: "https://crm.example.com",
  });
  assert.equal(email.subject, "Approval needed: 2 quotes");
  assert.match(email.text, /QT0091/);
  assert.match(email.text, /QT0092/);
  // Several quotes open the queue rather than one quote.
  assert.match(email.text, /\/quotes\?section=items$/m);
});

test("outcomes carry the manager's note, escaped in HTML", () => {
  const email = buildApprovalEmail("changes_requested", {
    actorName: "Manager",
    quotes: [quote],
    note: "Add <b>delivery</b> & re-send",
    appUrl: "https://crm.example.com",
  });
  assert.match(email.subject, /^Changes requested: QT0091/);
  assert.match(email.text, /Note from Manager:\nAdd <b>delivery<\/b> & re-send/);
  assert.match(email.html, /Add &lt;b&gt;delivery&lt;\/b&gt; &amp; re-send/);
  assert.doesNotMatch(email.html, /<b>delivery<\/b>/);
});

test("without a configured CRM address the email still goes out, without a link", () => {
  const email = buildApprovalEmail("review_approved", { actorName: "Manager", quotes: [quote], appUrl: null });
  assert.match(email.subject, /^Quote approved: QT0091/);
  assert.doesNotMatch(email.text, /https?:/);
  assert.doesNotMatch(email.html, /<a /);
});

test("each email opens the same page as the matching bell notification", () => {
  const cases = [
    ["review_requested", "review_requested"],
    ["review_approved", "review_approved"],
    ["changes_requested", "changes_requested"],
    ["conversion_requested", "conversion_requested"],
    ["conversion_approved", "conversion_approved"],
    ["conversion_returned", "conversion_returned"],
  ] as const;
  for (const [event, kind] of cases) {
    const search = quoteNotificationSearch(kind, "q1");
    const params = new URLSearchParams(approvalPath(event, ["q1"]).split("?")[1]);
    assert.equal(params.get("section") ?? undefined, search.section, event);
    assert.equal(params.get("quote") ?? undefined, search.quote, event);
  }
});

test("source refs are stable per event and recipient", () => {
  assert.equal(
    approvalSourceRef("review_requested", "2026-10-22T09:00:00.000Z:q1", "manager"),
    "approval:review_requested:2026-10-22T09:00:00.000Z:q1:manager",
  );
  assert.notEqual(
    approvalSourceRef("review_requested", "k", "manager-a"),
    approvalSourceRef("review_requested", "k", "manager-b"),
  );
});
