import assert from "node:assert/strict";
import test from "node:test";
import {
  mapDealImportRow,
  normalizeImportedDealStage,
} from "../src/features/deals/application/deal-spreadsheet.ts";

test("maps Zoho stages into the canonical deal pipeline", () => {
  assert.deepEqual(normalizeImportedDealStage("Qualification"), {
    stage: "Contacted",
    status: "On Track",
    probability: 10,
  });
  assert.deepEqual(normalizeImportedDealStage("Needs Analysis"), {
    stage: "Contacted",
    status: "On Track",
    probability: 10,
  });
  assert.deepEqual(normalizeImportedDealStage("Identify Decision Makers"), {
    stage: "Quote Sent",
    status: "On Track",
    probability: 50,
  });
  // 80% (customer approved) is manual only, so late Zoho stages import as quote approved.
  assert.deepEqual(normalizeImportedDealStage("Proposal/Price Quote"), {
    stage: "Quote Sent",
    status: "On Track",
    probability: 50,
  });
  assert.deepEqual(normalizeImportedDealStage("Negotiation/Review"), {
    stage: "Quote Sent",
    status: "On Track",
    probability: 50,
  });
  assert.deepEqual(normalizeImportedDealStage("Closed Won"), {
    stage: "Closed Won",
    status: "Closed Won",
    probability: 100,
  });
  assert.deepEqual(normalizeImportedDealStage("Closed Lost"), {
    stage: "Contacted",
    status: "Closed Lost",
    probability: 0,
  });
});

test("maps the retained Zoho columns without carrying migration metadata", () => {
  const mapped = mapDealImportRow({
    "Deal Name": "Sacred Heart Baby steps",
    "Account Name": "Sacred Heart Baby steps",
    "Contact Name": "Tracy Travy",
    Stage: "Proposal/Price Quote",
    "Probability (%)": "75",
    Amount: "7499",
    "Closing Date": "2026-08-26",
    Description: "Six campuses",
    "Last Activity Time": "2026-08-20 09:15:00",
    "Lead Source": "Web Research",
    "Reason For Loss": "",
    "Deal Owner": "Thabo Mokoena",
    "Record Id": "zcrm_123",
  });

  assert.deepEqual(mapped, {
    name: "Sacred Heart Baby steps",
    account: "Sacred Heart Baby steps",
    contactName: "Tracy Travy",
    contactEmail: undefined,
    stage: "Quote Sent",
    status: "On Track",
    value: 7499,
    probability: 50,
    closeDate: "2026-08-26",
    ownerName: undefined,
    description: "Six campuses",
    lastContactedAt: "2026-08-20T09:15:00+02:00",
    leadSource: "Web Research",
    lossReason: undefined,
    productId: undefined,
    quantity: undefined,
  });
});
