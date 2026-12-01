import assert from "node:assert/strict";
import test from "node:test";
import { normalizeProvince, provinceFor } from "../convex/province.lib.ts";
import { campaignTag } from "../convex/leadFormReengage.lib.ts";

test("lead-form codes, names and abbreviations become province names", () => {
  assert.equal(provinceFor("free_state"), "Free State");
  assert.equal(provinceFor("kwazulu-natal"), "KwaZulu-Natal");
  assert.equal(provinceFor("Kwazulu-natal"), "KwaZulu-Natal");
  assert.equal(provinceFor("KZN"), "KwaZulu-Natal");
  assert.equal(provinceFor("GP"), "Gauteng");
  assert.equal(provinceFor("Western Cape"), "Western Cape");
  assert.equal(provinceFor("nw"), "North West");
  assert.equal(provinceFor("Randburg"), null);
});

test("a 'Town, PROVINCE' value is split and unknown values are kept", () => {
  assert.deepEqual(normalizeProvince("Durban Central, KZN"), {
    state: "KwaZulu-Natal",
    province: "KwaZulu-Natal",
    town: "Durban Central",
  });
  assert.deepEqual(normalizeProvince("Florida Park, Roodepoort, GP"), {
    state: "Gauteng",
    province: "Gauteng",
    town: "Florida Park, Roodepoort",
  });
  assert.deepEqual(normalizeProvince("Vaal - Vereeniging"), { state: "Vaal - Vereeniging", province: null, town: "" });
  assert.deepEqual(normalizeProvince(""), { state: "", province: null, town: "" });
});

test("the campaign picks the longest matching tag", () => {
  const tags = ["Campaign", "Organization Apps", "Cubroid", "cubrod"];
  assert.equal(campaignTag("SYS – Customised Organization Apps – November 2026", tags), "Organization Apps");
  assert.equal(campaignTag("SYS – Cubroid Coding Blocks – Leads", tags), "Cubroid");
  assert.equal(campaignTag("New LeadSYS | Customised Organization Apps | Lead Generations campaign", tags), "Organization Apps");
  assert.equal(campaignTag("SYS – Engino", tags), undefined);
});
