# Email formatting

Manual email bodies use a shared Tiptap editor with Paragraph/Heading 1-3, bold, italic, underline, lists, links, left/center/right alignment, undo/redo, and clear formatting. Subjects remain plain text. The editor initializes only in the browser for TanStack SSR compatibility.

## Coverage

The toolbar is used in Emails > Send, regular templates, module bulk-send dialogs, Lead/Deal/Contact/Organization one-to-one composers, quote/invoice email dialogs, and Forecast template administration. Automatically generated demo and meeting messages keep their existing body generation. All outgoing signatures use the smaller display policy.

## Interfaces and persistence

- Send actions accept optional `messageDocument`, a serialized structured JSON document, while keeping `message` for old clients and plain-text histories.
- Regular and Forecast template APIs return/accept optional `bodyDocument`. Existing text-only templates are imported as literal paragraphs, with merge fields represented as atomic tokens; no data backfill is required.
- The shared editor returns both visible text and document. Backend `requireEmailContent` validates the document and derives canonical plain text rather than trusting a conflicting client message.
- Ordinary emails/templates retain a 5,000-character visible-text limit; Forecast templates retain 10,000. Documents are limited to 100,000 UTF-8 bytes, 2,000 nodes, and depth 12.
- Bulk preparation stores the original `messageDocument` with its request key. Forecast preparation stores personalized recipient snapshots with documents in `crm_forecast_email_recipient_snapshots` (one row per recipient to stay within Convex document limits), and activity records store `bodyDocumentSnapshot`. Retried requests do not pick up template edits; current eligibility still applies, and changed recipient addresses are excluded from snapshot retries.

## Rendering

`convex/emailDocument.lib.ts` permits only documented blocks, supported marks, alignment, safe links, and merge-field nodes. It escapes text and merge values and generates inline-styled email HTML; it never accepts arbitrary client HTML. HTTP/HTTPS/mailto links are supported. Unsupported pasted nodes and styles are normalized by the editor schema. Recipients also get a plain-text alternative; signatures, PDFs, price lists, and unsubscribe footers retain their existing delivery rules.

Preview components use the same HTML renderer as delivery. Merge-field buttons insert an atomic token at the editor cursor so formatting does not split placeholders.

## Signature sizing

`signatureDisplayWidth` renders signatures at one quarter of stored image width, capped at 120 CSS pixels: half the previous displayed width. The Settings preview and outgoing image HTML use the same helper. Existing storage, transparent PNG exports, enable/disable, CID attachment, and ownership behavior are unchanged.

## Verification and rollout

Run `npm run test:email-document`, affected email/template/signature/Forecast/quote tests, app and Convex TypeScript checks, and the production build. Verify toolbar commands, rich paste, merge-field insertion, template changes, draft retention, saved-document rendering, and mobile layouts in a browser.

Deploy the additive Convex schema/functions before rebuilding/deploying the frontend. Old clients continue to send plain text. Live email verification requires an explicitly authorized test recipient; local editor checks send no emails.
