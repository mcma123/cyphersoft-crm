import assert from "node:assert/strict";
import test from "node:test";
import {
  parseQuoteWorkspaceSearch,
  quoteWorkspaceSections,
  resolveQuoteWorkspaceSection,
} from "../src/features/quotes/application/quote-workspace-navigation.ts";
import {
  getDealsQuoteSearch,
  parseDealsWorkspaceSearch,
  toDealsQuoteSearch,
} from "../src/features/deals/application/deal-workspace-navigation.ts";

test("Deals defaults to Pipeline and its Quotes subpage defaults to quotes", () => {
  assert.deepEqual(parseDealsWorkspaceSearch({}), {});
  assert.equal(
    getDealsQuoteSearch(parseDealsWorkspaceSearch({ section: "quotes" })).section,
    "quotes",
  );
});

test("linked quotes open inside Deals without carrying Pipeline drawers or create state", () => {
  const search = toDealsQuoteSearch({ quote: "quote-a" });
  assert.equal(search.section, "quotes");
  assert.equal(search.quoteSection, "quotes");
  assert.equal(search.quote, "quote-a");
  assert.equal(search.deal, undefined);
  assert.equal(search.create, undefined);
});

test("all workspace sections survive Deals URL serialization and browser restoration", () => {
  for (const section of quoteWorkspaceSections) {
    const original = { section, quote: undefined, opportunity: undefined, organization: undefined };
    const urlSearch = Object.fromEntries(
      new URLSearchParams(
        Object.entries(toDealsQuoteSearch(original)).filter(([, value]) => value !== undefined) as [
          string,
          string,
        ][],
      ),
    );
    assert.deepEqual(getDealsQuoteSearch(parseDealsWorkspaceSearch(urlSearch)), original);
  }
});

test("standalone Quotes supports all sections and retains legacy deep links", () => {
  for (const section of quoteWorkspaceSections) {
    assert.deepEqual(parseQuoteWorkspaceSearch({ section, quote: "quote-a" }), {
      section,
      quote: "quote-a",
    });
  }
  assert.deepEqual(parseQuoteWorkspaceSearch({ quote: "quote-a" }), { quote: "quote-a" });
});

test("opportunity and organization create inputs round-trip through the embedded host", () => {
  const original = {
    section: "quotes" as const,
    quote: undefined,
    opportunity: "deal-a",
    organization: "Example Organization",
  };
  assert.deepEqual(
    getDealsQuoteSearch(parseDealsWorkspaceSearch(toDealsQuoteSearch(original))),
    original,
  );
});

test("closing a quote retains the current host and workspace section", () => {
  const closed = toDealsQuoteSearch({ section: "items", quote: undefined });
  assert.equal(closed.section, "quotes");
  assert.equal(closed.quoteSection, "items");
  assert.equal(getDealsQuoteSearch(closed).quote, undefined);
});

test("invalid search values cannot inject unsupported sections or document IDs", () => {
  assert.deepEqual(
    parseQuoteWorkspaceSearch({ section: "unknown", quote: 42, opportunity: [], organization: {} }),
    {},
  );
  const restored = parseDealsWorkspaceSearch({
    section: "quotes",
    quoteSection: "unknown",
    quote: 42,
  });
  assert.equal(getDealsQuoteSearch(restored).section, "quotes");
  assert.equal(restored.quote, undefined);
});

test("Pipeline create and record links remain backward compatible", () => {
  assert.deepEqual(parseDealsWorkspaceSearch({ create: "1", deal: "deal-a", quote: "ignored" }), {
    create: "1",
    deal: "deal-a",
  });
});

test("review links resolve to Quotes for ordinary users and Items for managers", () => {
  assert.equal(resolveQuoteWorkspaceSection("items", false), "quotes");
  assert.equal(resolveQuoteWorkspaceSection("items", true), "items");
  assert.equal(resolveQuoteWorkspaceSection(undefined, false), "quotes");
});

test("quotes viewed from an open deal drawer remember the deal to return to", () => {
  const search = toDealsQuoteSearch({ section: "quotes", quote: "quote-a" }, "deal-1");
  assert.equal(search.returnDeal, "deal-1");
  assert.equal(search.deal, undefined);
  const restored = parseDealsWorkspaceSearch({ ...search });
  assert.equal(restored.returnDeal, "deal-1");
  assert.equal("returnDeal" in getDealsQuoteSearch(restored), false);
  assert.equal(toDealsQuoteSearch({ quote: "quote-a" }).returnDeal, undefined);
  assert.equal(parseDealsWorkspaceSearch({ returnDeal: "deal-1" }).returnDeal, undefined);
});
