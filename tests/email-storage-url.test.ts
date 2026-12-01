import assert from "node:assert/strict";
import test from "node:test";
import { normalizeConvexStorageUrl } from "../src/lib/convex-storage-url.ts";

const deployment = "https://backend.example.com";

test("HTTP uploads use the same backend over HTTPS without changing signed URL bytes", () => {
  const url = "http://backend.example.com/api/storage/upload?token=abc%2fDEF+123&x=%20&x=2#fragment";
  assert.equal(normalizeConvexStorageUrl(url, deployment), url.replace("http:", "https:"));
});

test("stored signature and price-list URLs use HTTPS on the active backend", () => {
  const url = "http://backend.example.com/api/storage/file-id";
  assert.equal(normalizeConvexStorageUrl(url, deployment), "https://backend.example.com/api/storage/file-id");
});

test("secure URLs and unrelated storage hosts remain unchanged", () => {
  for (const url of [
    "https://backend.example.com/api/storage/upload?token=abc",
    "https://cdn.example.com/file.png",
    "http://other.example.com/file.png",
    "http://backend.example.com.attacker.test/file.png",
    "http://backend.example.com:3210/file.png",
  ]) {
    assert.equal(normalizeConvexStorageUrl(url, deployment), url);
  }
});

test("explicit matching ports are preserved", () => {
  const url = "http://backend.example.com:8443/api/storage/upload?token=abc";
  assert.equal(normalizeConvexStorageUrl(url, "https://backend.example.com:8443"), url.replace("http:", "https:"));
});

test("local HTTP deployments keep HTTP uploads", () => {
  const url = "http://127.0.0.1:3210/api/storage/upload?token=abc";
  assert.equal(normalizeConvexStorageUrl(url, "http://127.0.0.1:3210"), url);
});

test("missing previews and malformed URLs stay unchanged", () => {
  assert.equal(normalizeConvexStorageUrl(null, deployment), null);
  assert.equal(normalizeConvexStorageUrl(undefined, deployment), undefined);
  assert.equal(normalizeConvexStorageUrl("invalid", deployment), "invalid");
  const url = "http://backend.example.com/file.png";
  assert.equal(normalizeConvexStorageUrl(url, "invalid"), url);
});
