import assert from "node:assert/strict";
import test from "node:test";

import {
  nationalPhoneDigits,
  phoneSearchKey,
  rankSearchRecords,
  searchRank,
} from "../convex/globalSearch.lib.ts";

test("global search ranks exact and prefix matches ahead of partial matches", () => {
  assert.equal(searchRank("Reddam House", ["Reddam House", "Cape Town"], "reddam house"), 0);
  assert.equal(searchRank("Reddam House", ["Reddam House", "Cape Town"], "redd"), 1);
  assert.equal(searchRank("Organization account", ["Barry Berkowitz"], "barry"), 2);
  assert.equal(searchRank("Organization account", ["Barry Berkowitz"], "berko"), 3);
  assert.equal(searchRank("Organization account", ["Barry Berkowitz"], "missing"), null);
});

test("global search applies relevance, recency, and per-group limits", () => {
  const results = rankSearchRecords(
    [
      {
        value: "older prefix",
        primary: "Alpha Organization",
        fields: ["Alpha Organization"],
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      {
        value: "newer prefix",
        primary: "Alpha Academy",
        fields: ["Alpha Academy"],
        updatedAt: "2026-02-01T00:00:00.000Z",
      },
      {
        value: "partial",
        primary: "Organization Alpha",
        fields: ["Organization Alpha"],
        updatedAt: "2026-03-01T00:00:00.000Z",
      },
    ],
    "alpha",
    2,
  );

  assert.deepEqual(results, ["newer prefix", "older prefix"]);
});

import {
  GLOBAL_SEARCH_TYPES,
  globalSearchDestination,
} from "../src/components/global-search-navigation.ts";
import { parseQuoteWorkspaceSearch } from "../src/features/quotes/application/quote-workspace-navigation.ts";

test("every search result opens its own record through the module's deep link", () => {
  const open = (type: (typeof GLOBAL_SEARCH_TYPES)[number]) =>
    globalSearchDestination({ id: "rec-1", type, title: "Rosebank High", subtitle: "" });
  assert.deepEqual(open("lead"), { to: "/leads", search: { lead: "rec-1" } });
  assert.deepEqual(open("deal"), { to: "/deals", search: { deal: "rec-1" } });
  assert.deepEqual(open("organization"), { to: "/organizations", search: { organization: "rec-1" } });
  assert.deepEqual(open("contact"), { to: "/contacts", search: { contact: "rec-1" } });
  assert.deepEqual(open("quote"), { to: "/quotes", search: { quote: "rec-1" } });
  assert.deepEqual(open("invoice"), { to: "/quotes", search: { section: "invoices", invoice: "rec-1" } });
  assert.deepEqual(open("deliveryNote"), {
    to: "/quotes",
    search: { section: "deliveryNotes", deliveryNote: "rec-1" },
  });
  assert.deepEqual(open("task"), { to: "/tasks", search: { task: "rec-1" } });
  assert.deepEqual(open("demo"), { to: "/demos", search: { demo: "rec-1" } });
  assert.deepEqual(open("product"), { to: "/products", search: { product: "rec-1" } });
  assert.deepEqual(open("account"), { to: "/accounts", search: { q: "Rosebank High" } });
});

test("the Quotes page keeps invoice and delivery-note deep links", () => {
  assert.deepEqual(parseQuoteWorkspaceSearch({ section: "invoices", invoice: "inv-1" }), {
    section: "invoices",
    invoice: "inv-1",
  });
  assert.deepEqual(parseQuoteWorkspaceSearch({ section: "deliveryNotes", deliveryNote: "dn-1" }), {
    section: "deliveryNotes",
    deliveryNote: "dn-1",
  });
});

test("document numbers match case-insensitively by prefix", () => {
  assert.equal(searchRank("QT0091", ["QT0091", "Rosebank High"], "qt00"), 1);
  assert.equal(searchRank("IN0012", ["IN0012"], "in0012"), 0);
});

test("a phone search matches the number in any common format", () => {
  for (const query of ["0821234567", "082 123 4567", "+27 82 123 4567", "0027821234567", "(082) 123-4567"]) {
    assert.equal(phoneSearchKey(query), "821234567", query);
  }
  assert.equal(nationalPhoneDigits("+27 (0)82 123 4567"), "821234567");
  // Not a phone search: names, emails, quote numbers and short digit runs.
  for (const query of ["Eastern Hills", "ian@organization.co.za", "QT0103", "2026", "12345"]) {
    assert.equal(phoneSearchKey(query), null, query);
  }

  const lead = ["Eastern Hills Academy", ["Eastern Hills Academy"], ["082 123 4567", ""]] as const;
  assert.equal(searchRank(lead[0], lead[1], "0821234567", lead[2]), 0);
  assert.equal(searchRank(lead[0], lead[1], "+27821234567", lead[2]), 0);
  // Part of a number still finds it.
  assert.equal(searchRank(lead[0], lead[1], "123 4567", lead[2]), 2);
  assert.equal(searchRank(lead[0], lead[1], "0829999999", lead[2]), null);
});

test("records linked to a matched lead are listed after the direct matches", () => {
  const results = rankSearchRecords(
    [
      { value: "linked-demo", primary: "Eastern Hills Academy", fields: [], related: true, updatedAt: "2026-11-10" },
      { value: "unrelated", primary: "Other Organization", fields: [], updatedAt: "2026-11-11" },
      { value: "direct", primary: "Booked 0821234567", fields: ["0821234567"], updatedAt: "2026-01-01" },
    ],
    "082 123 4567",
    5,
  );
  // "direct" only matches as text when typed the same way; the linked demo always shows.
  assert.deepEqual(results, ["linked-demo"]);

  const byText = rankSearchRecords(
    [
      { value: "linked", primary: "Demo", fields: [], related: true, updatedAt: "2026-11-11" },
      { value: "direct", primary: "Eastern Hills", fields: [], updatedAt: "2026-01-01" },
    ],
    "eastern",
    5,
  );
  assert.deepEqual(byText, ["direct", "linked"]);
});

test("archived records are still found but listed after active records of the same rank", () => {
  const results = rankSearchRecords(
    [
      { value: "archived newer", primary: "Rosebank High", fields: [], updatedAt: "2026-03-01T00:00:00.000Z", archived: true },
      { value: "active older", primary: "Rosebank High", fields: [], updatedAt: "2026-01-01T00:00:00.000Z" },
      { value: "active partial", primary: "Old Rosebank", fields: ["Old Rosebank"], updatedAt: "2026-04-01T00:00:00.000Z" },
    ],
    "rosebank high",
    5,
  );
  assert.deepEqual(results, ["active older", "archived newer"]);
});
