import assert from "node:assert/strict";
import test from "node:test";
import {
  EMAIL_RECIPIENT_FILTER_COLUMNS,
  MAX_RECIPIENT_FILTERS,
  markUploadedBatches,
  matchesQuoteFilters,
  quoteEmailStatus,
  matchRecipientCandidates,
  normalizeRecipientFilters,
  periodStart,
  recipientSortsFor,
  selectRecipientCandidates,
  type EmailRecipientCandidate,
} from "../convex/emailRecipients.lib.ts";
import { DEAL_FILTER_COLUMNS, filterDealsExact, matchesDealFilters } from "../convex/dealFilters.lib.ts";
import { matchesLeadExactFilter } from "../convex/leadViewCounts.lib.ts";
import { dealFilterColumns } from "../src/features/deals/application/filter-deals.ts";
import { leadFilterableColumns } from "../src/features/leads/application/filter-leads.ts";

function candidate(id: string, overrides: Partial<EmailRecipientCandidate> = {}): EmailRecipientCandidate {
  return { id, name: id.toUpperCase(), company: "Organization", searchText: "", ownerName: null, ...overrides };
}

const batch = "2026-10-15T09:00:00.000Z";
const candidates = () => [
  candidate("a", { createdAt: "2026-10-19T08:00:00.000Z", updatedAt: "2026-10-19T08:00:00.000Z" }),
  candidate("b", { createdAt: batch, updatedAt: "2026-10-18T10:00:00.000Z", reassignedAt: "2026-10-18T10:00:00.000Z" }),
  candidate("c", { createdAt: batch, updatedAt: "2026-10-01T10:00:00.000Z" }),
  candidate("d", { createdAt: "2026-09-01T08:00:00.000Z", reassignedAt: "2026-09-02T08:00:00.000Z" }),
];

test("name sort stays the default", () => {
  const { records } = selectRecipientCandidates(candidates(), "", 50);
  assert.deepEqual(records.map((record) => record.id), ["a", "b", "c", "d"]);
});

test("recently added sorts newest first and the period narrows it", () => {
  const all = selectRecipientCandidates(candidates(), "", 50, { sort: "added" });
  // b and c share a time, so they fall back to name order.
  assert.deepEqual(all.records.map((record) => record.id), ["a", "b", "c", "d"]);
  const week = selectRecipientCandidates(candidates(), "", 50, { sort: "added", since: Date.parse("2026-10-12T00:00:00.000Z") });
  assert.deepEqual(week.records.map((record) => record.id), ["a", "b", "c"]);
});

test("uploads are rows created together in one batch", () => {
  const marked = markUploadedBatches(candidates());
  assert.deepEqual(marked.filter((item) => item.uploaded).map((item) => item.id), ["b", "c"]);
  const { records } = selectRecipientCandidates(marked, "", 50, { sort: "uploaded" });
  assert.deepEqual(records.map((record) => record.id), ["b", "c"]);
});

test("recently reassigned shows only reassigned records, newest change first", () => {
  const { records } = selectRecipientCandidates(candidates(), "", 50, { sort: "reassigned" });
  assert.deepEqual(records.map((record) => record.id), ["b", "d"]);
});

test("recently updated orders by the last change", () => {
  const { records } = selectRecipientCandidates(candidates(), "", 50, { sort: "updated" });
  assert.deepEqual(records.map((record) => record.id), ["a", "b", "c"]);
});

test("periods and module sort options", () => {
  const now = Date.parse("2026-10-19T10:00:00.000Z");
  const startOfToday = Date.parse("2026-10-18T22:00:00.000Z");
  assert.equal(periodStart("any", now, startOfToday), null);
  assert.equal(periodStart("today", now, startOfToday), startOfToday);
  assert.equal(periodStart("7d", now, startOfToday), now - 7 * 86_400_000);
  assert.ok(recipientSortsFor("leads").some((sort) => sort.value === "reassigned"));
  assert.ok(!recipientSortsFor("contacts").some((sort) => sort.value === "reassigned"));
  assert.ok(!recipientSortsFor("demos").some((sort) => sort.value === "uploaded"));
});

test("recipient filters accept only Leads and Deals columns, once each, with a value", () => {
  assert.deepEqual(normalizeRecipientFilters("leads", undefined), { ok: true, filters: [] });
  assert.deepEqual(normalizeRecipientFilters("leads", [{ column: "tag", value: "  Campaign  " }]), {
    ok: true,
    filters: [{ column: "tag", value: "Campaign" }],
  });
  assert.equal(normalizeRecipientFilters("contacts", [{ column: "tag", value: "x" }]).ok, false);
  assert.equal(normalizeRecipientFilters("leads", [{ column: "owner", value: "x" }]).ok, false);
  assert.equal(normalizeRecipientFilters("deals", [{ column: "owner", value: "Tubs" }]).ok, true);
  assert.equal(
    normalizeRecipientFilters("leads", [
      { column: "tag", value: "a" },
      { column: "tag", value: "b" },
    ]).ok,
    false,
  );
  assert.equal(normalizeRecipientFilters("leads", [{ column: "tag", value: "  " }]).ok, false);
  const tooMany = Array.from({ length: MAX_RECIPIENT_FILTERS + 1 }, (_, index) => ({ column: `c${index}`, value: "x" }));
  assert.equal(normalizeRecipientFilters("leads", tooMany).ok, false);
});

test("recipient filter columns match the Leads and Deals page filters", () => {
  assert.deepEqual([...EMAIL_RECIPIENT_FILTER_COLUMNS.leads], leadFilterableColumns.map((column) => column.key));
  assert.deepEqual([...EMAIL_RECIPIENT_FILTER_COLUMNS.deals], [...DEAL_FILTER_COLUMNS]);
  assert.deepEqual([...EMAIL_RECIPIENT_FILTER_COLUMNS.deals], dealFilterColumns.map((column) => column.key));
});

test("the match count covers every match, not just the visible page", () => {
  const candidates = Array.from({ length: 250 }, (_, index) => candidate(`lead-${String(index).padStart(3, "0")}`));
  const page = selectRecipientCandidates(candidates, "", 100);
  assert.equal(page.records.length, 100);
  assert.equal(page.truncated, true);
  assert.equal(page.total, 250);
  assert.equal(matchRecipientCandidates(candidates, "").length, 250);
  assert.deepEqual(
    matchRecipientCandidates(candidates, "").slice(0, 100).map((item) => item.id),
    page.records.map((item) => item.id),
  );
});

test("lead filters match stored documents like the Leads page", () => {
  const lead = {
    tag: "Campaign",
    ownerName: "Tubs",
    leadOwner: "Tubs",
    source: "Meta",
    status: "New",
    value: 5000,
    score: 75,
    rating: "Warm",
  };
  assert.equal(matchesLeadExactFilter(lead, { column: "tag", value: "Campaign" }), true);
  assert.equal(matchesLeadExactFilter(lead, { column: "tag", value: "Other" }), false);
  assert.equal(matchesLeadExactFilter(lead, { column: "leadOwner", value: "Tubs" }), true);
  assert.equal(matchesLeadExactFilter(lead, { column: "leadSource", value: "Meta" }), true);
  assert.equal(matchesLeadExactFilter(lead, { column: "leadStatus", value: "New" }), true);
  assert.equal(matchesLeadExactFilter(lead, { column: "annualRevenue", value: "5000" }), true);
  assert.equal(matchesLeadExactFilter(lead, { column: "rating", value: "75" }), true);
  assert.equal(matchesLeadExactFilter(lead, { column: "rating", value: "Warm" }), true);
});

test("deal filters match case-insensitively and agree with the Deals page filter", () => {
  const deals = [
    { id: "a", owner: "Tubs", tag: "Campaign", stage: "Quote Sent" },
    { id: "b", owner: "Sam", tag: "campaign", stage: "Approved" },
    { id: "c", owner: "Tubs", tag: "", stage: "Approved" },
  ] as unknown as Array<Record<(typeof DEAL_FILTER_COLUMNS)[number], unknown> & { id: string }>;
  const filters = [{ column: "tag" as const, value: "CAMPAIGN" }];
  assert.deepEqual(
    deals.filter((deal) => matchesDealFilters(deal, filters)).map((deal) => deal.id),
    filterDealsExact(deals, filters).map((deal) => deal.id),
  );
  assert.deepEqual(filterDealsExact(deals, filters).map((deal) => deal.id), ["a", "b"]);
  assert.deepEqual(
    filterDealsExact(deals, [...filters, { column: "owner", value: "tubs" }]).map((deal) => deal.id),
    ["a"],
  );
});

test("quote recipient filters allow several products but one status", () => {
  const ok = normalizeRecipientFilters("quotes", [
    { column: "product", value: "p1" },
    { column: "product", value: "p2" },
    { column: "status", value: "Sent" },
  ]);
  assert.equal(ok.ok, true);
  assert.equal(normalizeRecipientFilters("quotes", [
    { column: "product", value: "p1" },
    { column: "product", value: "p1" },
  ]).ok, false);
  assert.equal(normalizeRecipientFilters("quotes", [
    { column: "status", value: "Sent" },
    { column: "status", value: "Draft" },
  ]).ok, false);
  assert.equal(normalizeRecipientFilters("quotes", [{ column: "stage", value: "x" }]).ok, false);
  // Repeating a column stays refused for Leads and Deals.
  assert.equal(normalizeRecipientFilters("leads", [
    { column: "tag", value: "a" },
    { column: "tag", value: "b" },
  ]).ok, false);
  assert.equal(normalizeRecipientFilters("organizations", [{ column: "product", value: "p1" }]).ok, false);
});

test("quotes match any chosen product and the derived status", () => {
  const sent = { status: "Sent" };
  const invoiced = { status: "Accepted", convertedInvoiceId: "inv-1" };
  const cuberoid = new Set(["cuberoid"]);
  assert.equal(quoteEmailStatus(sent), "Sent");
  assert.equal(quoteEmailStatus(invoiced), "Invoiced");
  assert.equal(matchesQuoteFilters(sent, cuberoid, []), true);
  assert.equal(matchesQuoteFilters(sent, cuberoid, [{ column: "product", value: "cuberoid" }]), true);
  assert.equal(
    matchesQuoteFilters(sent, cuberoid, [
      { column: "product", value: "robotics" },
      { column: "product", value: "cuberoid" },
    ]),
    true,
  );
  assert.equal(matchesQuoteFilters(sent, cuberoid, [{ column: "product", value: "robotics" }]), false);
  assert.equal(matchesQuoteFilters(invoiced, cuberoid, [{ column: "status", value: "Accepted" }]), false);
  assert.equal(matchesQuoteFilters(invoiced, cuberoid, [{ column: "status", value: "Invoiced" }]), true);
});
