import assert from "node:assert/strict";
import test from "node:test";
import {
  EMAIL_FOLLOW_UP_VALUES,
  emailFollowUpStatus,
  hasEmailFollowUpFilter,
  leadEmailFollowUpMap,
} from "../convex/leadEmailFollowUp.lib.ts";

const [ONCE, FOLLOWED] = EMAIL_FOLLOW_UP_VALUES;

test("bulk-emailed 10% leads without a booking need a follow-up; the count sets the stage", () => {
  assert.equal(emailFollowUpStatus({ bulkEmailsSent: 0, probability: 10, booked: false }), "");
  assert.equal(emailFollowUpStatus({ bulkEmailsSent: 1, probability: 10, booked: false }), ONCE);
  assert.equal(emailFollowUpStatus({ bulkEmailsSent: 2, probability: 10, booked: false }), FOLLOWED);
  assert.equal(emailFollowUpStatus({ bulkEmailsSent: 5, probability: 10, booked: false }), FOLLOWED);
  assert.equal(emailFollowUpStatus({ bulkEmailsSent: 1, probability: 0, booked: false }), "");
  assert.equal(emailFollowUpStatus({ bulkEmailsSent: 1, probability: 20, booked: false }), "");
  assert.equal(emailFollowUpStatus({ bulkEmailsSent: 1, probability: null, booked: false }), "");
  assert.equal(emailFollowUpStatus({ bulkEmailsSent: 1, probability: 10, booked: true }), "");
});

test("only sent lead messages count, and any live demo or booked link means booked", () => {
  const leads = ["a", "b", "c", "d", "e", "f", "g", "h"].map((_id) => ({ _id }));
  const probabilities = new Map(leads.map((lead) => [lead._id, 10]));
  const sent = (targetId: string, status = "sent", targetType = "lead") => ({ targetId, status, targetType });
  const map = leadEmailFollowUpMap(leads, {
    messages: [
      sent("a"),
      sent("b"), sent("b"),
      sent("c"), sent("c", "failed"),
      sent("d", "failed"),
      sent("e", "sent", "contact"),
      sent("f"), sent("g"), sent("h"),
    ],
    demos: [
      { status: "Scheduled", sourceLeadId: "f" },
      { status: "Cancelled", sourceLeadId: "g" },
      { status: "No-show", sourceLeadId: "g" },
      { status: "Completed", sourceDealId: "deal-h" },
    ],
    bookedLinks: [],
    deals: [{ _id: "deal-h", sourceLeadId: "h" }],
    probabilities,
  });
  assert.equal(map.get("a"), ONCE);
  assert.equal(map.get("b"), FOLLOWED);
  assert.equal(map.get("c"), ONCE, "a failed send is not counted");
  assert.equal(map.has("d"), false, "only failed sends");
  assert.equal(map.has("e"), false, "contact messages are not lead emails");
  assert.equal(map.has("f"), false, "scheduled demo = booked");
  assert.equal(map.get("g"), ONCE, "cancelled / no-show demos do not count as booked");
  assert.equal(map.has("h"), false, "a demo on the lead's deal counts");

  const linked = leadEmailFollowUpMap([{ _id: "a" }], {
    messages: [sent("a")],
    demos: [],
    bookedLinks: [{ leadId: "a" }],
    deals: [],
    probabilities,
  });
  assert.equal(linked.has("a"), false, "a booked booking link = booked");
});

test("filter detection", () => {
  assert.equal(hasEmailFollowUpFilter([{ column: "tag" }]), false);
  assert.equal(hasEmailFollowUpFilter([{ column: "emailFollowUp" }]), true);
});
