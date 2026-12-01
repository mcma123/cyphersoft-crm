# Purpose

This slice owns the read-only stock reporting experience derived from Product inventory data.

## Ownership

- Owns the Stock Report page, its Convex query binding, and stock reporting presentation

## Local Contracts

- `crm_products` is the only inventory source of truth; do not create a separate stock table or local stock dataset.
- Stock Report is read-only. Inventory changes belong in the Products module or the atomic paid-invoice delivery workflow owned by Quotes.
- The Stock module permission may be read/write for operational profiles even though this report remains derived; users with write access manage the underlying inventory through Products.
- Report totals and statuses must be derived from persisted product stock mode, quantity, threshold, price, and status fields.

## Work Guidance

- Important files:
  - `ui/use-stock-report.ts`
  - `ui/stock-report-page.tsx`
  - `convex/products.ts`

## Verification

- `npx tsc --noEmit`
- `npx convex dev --once`
- `npx convex data crm_products`

## Child DOX Index

- No deeper child DOX docs yet.
