import assert from "node:assert/strict";
import test from "node:test";

import { normalizeListSort } from "../convex/listSort.lib.ts";
import {
  ARCHIVED_QUOTE_SORT_OPTIONS,
  DEFAULT_ARCHIVED_QUOTE_SORT,
  DEFAULT_QUOTE_SORT,
  QUOTE_SORT_OPTIONS,
  sortArchivedQuotes,
  sortDeliveryNotes,
  sortInvoices,
  sortQuotes,
  sortSales,
} from "../src/features/quotes/application/quote-sort.ts";
import { sortProducts } from "../src/features/products/application/product-sort.ts";

const quotes = [
  {
    id: "q1",
    quoteNumber: "QT0002",
    organization: "beta High",
    date: "2026-06-10",
    total: 500,
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-20T00:00:00.000Z",
    archivedAt: "2026-07-01T00:00:00.000Z",
  },
  {
    id: "q2",
    quoteNumber: "QT0010",
    organization: "Alpha Primary",
    date: "2026-06-12",
    total: 1500,
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-15T00:00:00.000Z",
    archivedAt: "2026-07-03T00:00:00.000Z",
  },
  {
    id: "q3",
    quoteNumber: "QT0001",
    organization: "Gamma College",
    date: "2026-05-29",
    total: 900,
    createdAt: null,
    updatedAt: "2026-06-25T00:00:00.000Z",
    archivedAt: null,
  },
];

const ids = (records: Array<{ id: string }>) => records.map((record) => record.id);

test("quotes default to recently updated", () => {
  assert.deepEqual(ids(sortQuotes(quotes, DEFAULT_QUOTE_SORT)), ["q3", "q1", "q2"]);
});

test("quotes sort by date added with missing values last in both directions", () => {
  assert.deepEqual(ids(sortQuotes(quotes, { key: "createdAt", dir: "desc" })), ["q2", "q1", "q3"]);
  assert.deepEqual(ids(sortQuotes(quotes, { key: "createdAt", dir: "asc" })), ["q1", "q2", "q3"]);
});

test("quotes sort by quote date, total, number (numeric-aware) and organization", () => {
  assert.deepEqual(ids(sortQuotes(quotes, { key: "date", dir: "desc" })), ["q2", "q1", "q3"]);
  assert.deepEqual(ids(sortQuotes(quotes, { key: "total", dir: "desc" })), ["q2", "q3", "q1"]);
  assert.deepEqual(ids(sortQuotes(quotes, { key: "number", dir: "asc" })), ["q3", "q1", "q2"]);
  assert.deepEqual(ids(sortQuotes(quotes, { key: "organization", dir: "asc" })), ["q2", "q1", "q3"]);
});

test("archive defaults to recently archived and accepts quote options", () => {
  assert.deepEqual(ids(sortArchivedQuotes(quotes, DEFAULT_ARCHIVED_QUOTE_SORT)), ["q2", "q1", "q3"]);
  assert.deepEqual(ids(sortArchivedQuotes(quotes, { key: "total", dir: "asc" })), ["q1", "q3", "q2"]);
  assert.deepEqual(
    normalizeListSort({ key: "archivedAt" }, QUOTE_SORT_OPTIONS, DEFAULT_QUOTE_SORT),
    DEFAULT_QUOTE_SORT,
  );
  assert.deepEqual(
    normalizeListSort({ key: "archivedAt" }, ARCHIVED_QUOTE_SORT_OPTIONS, DEFAULT_QUOTE_SORT),
    { key: "archivedAt", dir: "desc" },
  );
});

test("invoices sort by paid date with unpaid invoices last", () => {
  const invoices = [
    { id: "i1", invoiceNumber: "IN0009", organization: "B", date: "2026-06-01", total: 10, paidAt: null, updatedAt: "2026-06-03" },
    { id: "i2", invoiceNumber: "IN0011", organization: "A", date: "2026-06-02", total: 30, paidAt: "2026-06-05", updatedAt: "2026-06-02" },
    { id: "i3", invoiceNumber: "IN0010", organization: "C", date: "2026-06-03", total: 20, paidAt: "2026-06-04", updatedAt: "2026-06-01" },
  ];
  assert.deepEqual(ids(sortInvoices(invoices, { key: "paidAt", dir: "desc" })), ["i2", "i3", "i1"]);
  assert.deepEqual(ids(sortInvoices(invoices, { key: "paidAt", dir: "asc" })), ["i3", "i2", "i1"]);
  assert.deepEqual(ids(sortInvoices(invoices, { key: "number", dir: "desc" })), ["i2", "i3", "i1"]);
  assert.deepEqual(ids(sortInvoices(invoices, { key: "total", dir: "desc" })), ["i2", "i3", "i1"]);
});

test("delivery notes sort by delivery date and organization", () => {
  const notes = [
    { id: "d1", deliveryNoteNumber: "DN0001", organization: "Zeta", date: "2026-06-01", createdAt: "2026-06-01", updatedAt: "2026-06-09" },
    { id: "d2", deliveryNoteNumber: "DN0002", organization: "Eta", date: "2026-06-08", createdAt: "2026-06-08", updatedAt: "2026-06-08" },
  ];
  assert.deepEqual(ids(sortDeliveryNotes(notes, { key: "updatedAt", dir: "desc" })), ["d1", "d2"]);
  assert.deepEqual(ids(sortDeliveryNotes(notes, { key: "date", dir: "desc" })), ["d2", "d1"]);
  assert.deepEqual(ids(sortDeliveryNotes(notes, { key: "organization", dir: "asc" })), ["d2", "d1"]);
});

test("sales sort by sale date, quantity and customer", () => {
  const sales = [
    { id: "s1", transactionDate: "2026-05-01", invoiceReceiptNo: "R2", customer: "Beta", productDescription: "Kit", qtySold: 5, updatedAt: "2026-06-01" },
    { id: "s2", transactionDate: "2026-06-01", invoiceReceiptNo: "R1", customer: "alpha", productDescription: "Pack", qtySold: 2, updatedAt: "2026-05-01" },
  ];
  assert.deepEqual(ids(sortSales(sales, { key: "transactionDate", dir: "desc" })), ["s2", "s1"]);
  assert.deepEqual(ids(sortSales(sales, { key: "qtySold", dir: "desc" })), ["s1", "s2"]);
  assert.deepEqual(ids(sortSales(sales, { key: "customer", dir: "asc" })), ["s2", "s1"]);
});

test("products sort by name, price, stock, sku and date added", () => {
  const products = [
    { id: "p1", sku: "SKU-10", name: "Robotics kit", price: 1200, stockMode: "Tracked", stockQuantity: 4, createdAt: "2026-01-02", updatedAt: "2026-03-01" },
    { id: "p2", sku: "SKU-2", name: "coding course", price: 300, stockMode: "Unlimited", stockQuantity: 999, createdAt: "2026-01-03", updatedAt: "2026-02-01" },
    { id: "p3", sku: "SKU-1", name: "Microscope", price: 800, stockMode: "Tracked", stockQuantity: 12, createdAt: "2026-01-01", updatedAt: "2026-04-01" },
  ];
  assert.deepEqual(ids(sortProducts(products, { key: "updatedAt", dir: "desc" })), ["p3", "p1", "p2"]);
  assert.deepEqual(ids(sortProducts(products, { key: "createdAt", dir: "desc" })), ["p2", "p1", "p3"]);
  assert.deepEqual(ids(sortProducts(products, { key: "name", dir: "asc" })), ["p2", "p3", "p1"]);
  assert.deepEqual(ids(sortProducts(products, { key: "priceZar", dir: "desc" })), ["p1", "p3", "p2"]);
  // Non-tracked stock modes have no meaningful quantity and sort last.
  assert.deepEqual(ids(sortProducts(products, { key: "stockQuantity", dir: "desc" })), ["p3", "p1", "p2"]);
  assert.deepEqual(ids(sortProducts(products, { key: "stockQuantity", dir: "asc" })), ["p1", "p3", "p2"]);
  assert.deepEqual(ids(sortProducts(products, { key: "sku", dir: "asc" })), ["p3", "p2", "p1"]);
});
