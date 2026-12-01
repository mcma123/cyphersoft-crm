import assert from "node:assert/strict";
import test from "node:test";

import {
  isNegotiatedPriceCategory,
  resolveQuoteLineUnitPrice,
} from "../convex/productPricing.lib.ts";

test("matches the Customised App category in any case and spelling", () => {
  for (const name of ["Customised APP", "customised app", "Customized App", "  Customised   App "]) {
    assert.equal(isNegotiatedPriceCategory(name), true, name);
  }
  for (const name of ["Apps", "Customised Organization App", "", undefined, null]) {
    assert.equal(isNegotiatedPriceCategory(name), false, String(name));
  }
});

test("normal products always use the catalog price, ignoring a sent price", () => {
  const product = { name: "Workshop", priceZar: 1500, category: "Training" };
  assert.equal(resolveQuoteLineUnitPrice(product), 1500);
  assert.equal(resolveQuoteLineUnitPrice(product, 1), 1500);
  assert.equal(resolveQuoteLineUnitPrice({ name: "Deleted", priceZar: 99 }, 5, 7), 99);
});

test("negotiated products use the typed price, rounded to cents", () => {
  const product = { name: "Customised App", priceZar: 0, category: "Customised APP" };
  assert.equal(resolveQuoteLineUnitPrice(product, 25000), 25000);
  assert.equal(resolveQuoteLineUnitPrice(product, 1234.567), 1234.57);
});

test("negotiated products keep the saved price when none is sent", () => {
  const product = { name: "Customised App", priceZar: 0, category: "Customised APP" };
  assert.equal(resolveQuoteLineUnitPrice(product, undefined, 18000), 18000);
  assert.equal(resolveQuoteLineUnitPrice(product, 20000, 18000), 20000);
});

test("negotiated products require a price above zero", () => {
  const product = { name: "Customised App", priceZar: 0, category: "Customised APP" };
  assert.throws(() => resolveQuoteLineUnitPrice(product), /Enter the negotiated price for Customised App/);
  assert.throws(() => resolveQuoteLineUnitPrice(product, 0), /greater than 0/);
  assert.throws(() => resolveQuoteLineUnitPrice(product, -10), /greater than 0/);
  assert.throws(() => resolveQuoteLineUnitPrice(product, Number.NaN), /greater than 0/);
});
