# Purpose

This slice owns product catalog behavior and UI.

## Ownership

- Owns product entities, product creation/catalog use cases, repository interfaces, infrastructure mappings, and products page UI

## Local Contracts

- Products in the negotiated-price category ("Customised App", any case, s/z spelling; `isNegotiatedPriceCategory` in `convex/productPricing.lib.ts`) have no catalog price: the form replaces Price with "Price is set on each quote", saves `priceZar: 0`, and cards/table show "Set on quote". The price is typed on each quote line.

- Product validation belongs in the application layer.
- Repository seed mapping belongs in infrastructure.
- UI should not become the source of truth for product creation rules.
- Persisted `crm_products` stock fields are the only inventory source of truth; the Stock Report reads them without maintaining separate stock records.
- Delivery-note generation may deduct quantities from `Tracked` products through the shared Convex stock helper; it must not decrement `Unlimited` or `On request` products or allow tracked quantities below zero.
- Product create and edit operations are available to product/stock managers, sales managers, and administrators; product deletion (single and bulk) is available to product/stock managers, sales managers, and administrators.

- Products have no archive. Product deleters can enter selection mode on the Products table, select individual or all products, and bulk delete after confirmation (`products.deleteProducts`, at most 100 per call; the client batches larger selections). Single and bulk deletion share one helper that audits `product.deleted` with aggregate type `product`.

- The Products table sort is client-side via `application/product-sort.ts` (Recently updated default, Date added, Name, Price, Stock quantity, SKU) with a browser-stored `SortMenu` choice (`cyphersoft:products:sort:v1`). Stock quantity sorting treats non-Tracked products as empty so they sort last. `getCatalog` rows include `createdAt` for "Date added".

## Work Guidance

- Deep link: `/products?product=<id>` opens that product's sheet once the catalog loads. Closing it clears the param.

- Important files:
  - `domain/product.ts`
  - `application/create-product.ts`
  - `application/list-products-catalog.ts`
  - `application/product-sort.ts`
  - `convex/products.ts`
  - `ui/use-products-page.ts`
  - `ui/products-page.tsx`
  - `ui/products-page.tsx` owns the product details side sheet and editable stock fields

## Verification

- `npx tsc --noEmit`
- `node --test --experimental-strip-types tests/quote-sort.test.ts` (includes product sort orders)

## Child DOX Index

- No deeper child DOX docs yet.
