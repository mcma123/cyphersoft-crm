import assert from "node:assert/strict";
import test from "node:test";
import {
  escapeSignatureText,
  MAX_SIGNATURE_BYTES,
  MAX_UPLOADED_SIGNATURE_BYTES,
  SIGNATURE_CONTENT_ID,
  maxSignatureBytes,
  signatureDisplayWidth,
  signatureHtml,
  signatureHtmlFromUrl,
  validateSignatureDimensions,
} from "../convex/emailSignature.lib.ts";

test("signature constants match the inline attachment contract", () => {
  assert.equal(SIGNATURE_CONTENT_ID, "crm-signature");
  assert.equal(MAX_SIGNATURE_BYTES, 200 * 1024);
});

test("signatureHtml references the inline CID attachment", () => {
  const html = signatureHtml("Thandi Mokoena", { width: 400, height: 120 });
  assert.match(html, /^<img src="cid:crm-signature" /);
  assert.match(html, /alt="Thandi Mokoena signature"/);
  assert.match(html, /width="100"/);
  assert.match(html, /max-width:120px;height:auto;display:block;margin-top:8px/);
});

test("signatureHtml escapes the sender name", () => {
  const html = signatureHtml(`<script>"O'Neil" & co</script>`);
  assert.ok(!html.includes("<script>"));
  assert.match(html, /alt="&lt;script&gt;&quot;O&#39;Neil&quot; &amp; co&lt;\/script&gt; signature"/);
  assert.equal(escapeSignatureText(`a&b<c>"d'`), "a&amp;b&lt;c&gt;&quot;d&#39;");
});

test("display width is a quarter of the exported width, capped, with a safe default", () => {
  assert.match(signatureHtml("A", { width: 120, height: 40 }), /width="30"/);
  assert.match(signatureHtml("A", { width: 2000, height: 40 }), /width="120"/);
  assert.match(signatureHtml("A"), /width="120"/);
  assert.match(signatureHtml("A", { width: Number.NaN }), /width="120"/);
  assert.match(signatureHtml("  "), /alt="Signature"/);
});

test("URL fallback escapes the source", () => {
  const html = signatureHtmlFromUrl("A", `https://x.test/s?a=1&b="2"`);
  assert.match(html, /src="https:\/\/x\.test\/s\?a=1&amp;b=&quot;2&quot;"/);
});

test("signature dimensions are validated", () => {
  assert.equal(validateSignatureDimensions(400, 120), null);
  assert.ok(validateSignatureDimensions(0, 10));
  assert.ok(validateSignatureDimensions(401, 10));
  assert.ok(validateSignatureDimensions(10.5, 10));
});

test("uploaded image signatures show larger than drawn ones and allow bigger files", () => {
  // Michael's 400x200 banner shows at 200px; an 800px upload shows at the 400px cap.
  assert.equal(signatureDisplayWidth({ width: 400, height: 200, source: "uploaded" }), 200);
  assert.equal(signatureDisplayWidth({ width: 800, height: 400, source: "uploaded" }), 400);
  assert.equal(signatureDisplayWidth({ width: 400, height: 120 }), 100);
  assert.match(signatureHtml("Michael", { width: 800, height: 400, source: "uploaded" }), /width="400" style="max-width:400px/);
  assert.match(signatureHtml("Thandi", { width: 400, height: 120 }), /max-width:120px/);
  assert.equal(validateSignatureDimensions(800, 400, "uploaded"), null);
  assert.match(validateSignatureDimensions(800, 400) ?? "", /400 pixels/);
  assert.match(validateSignatureDimensions(801, 400, "uploaded") ?? "", /800 pixels/);
  assert.equal(maxSignatureBytes("uploaded"), MAX_UPLOADED_SIGNATURE_BYTES);
  assert.equal(maxSignatureBytes(), MAX_SIGNATURE_BYTES);
});
