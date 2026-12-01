import assert from "node:assert/strict";
import test from "node:test";
import {
  demoRescheduledEmail,
  demoRescheduledSourceRef,
  rescheduleRecipients,
} from "../convex/demoReschedule.lib.ts";

test("the lead, the team on the demo and outside guests are each told once; the changer is left out", () => {
  const recipients = rescheduleRecipients({
    customer: { name: "Thandi Mokoena", email: " Thandi@EasternHills.co.za " },
    team: [
      { userId: "nthabiseng", name: "Nthabiseng", email: "nthabiseng@cyphersoft.co.za" },
      { userId: "barry", name: "Barry", email: "barry@cyphersoft.co.za" },
      { userId: "barry", name: "Barry", email: "barry@cyphersoft.co.za" },
      { userId: "julie", name: "Julie", email: null },
    ],
    guests: ["thandi@easternhills.co.za", "BARRY@cyphersoft.co.za", "principal@easternhills.co.za", "nope"],
    changedByUserId: "nthabiseng",
  });
  assert.deepEqual(
    recipients.map((r) => [r.role, r.userId, r.email]),
    [
      ["customer", null, "thandi@easternhills.co.za"],
      ["team", "barry", "barry@cyphersoft.co.za"],
      ["team", "julie", null],
      ["guest", null, "principal@easternhills.co.za"],
    ],
  );
});

test("no lead email: only the team and guests are told", () => {
  const recipients = rescheduleRecipients({
    customer: { name: "No email", email: "" },
    team: [{ userId: "barry", name: "Barry", email: "barry@cyphersoft.co.za" }],
    guests: [],
    changedByUserId: "someone-else",
  });
  assert.deepEqual(recipients.map((r) => r.role), ["team"]);
});

test("the email says the demo moved from the old to the new time", () => {
  const email = demoRescheduledEmail({
    recipientName: "Thandi Mokoena",
    organization: "Eastern Hills Academy",
    productLabel: "Cuberoid",
    demoType: "Online",
    previousWhen: "Tuesday, 10 November 2026 at 14:00",
    when: "Wednesday, 11 November 2026 at 14:00",
    zone: "Africa/Johannesburg",
    changedByName: "",
    online: true,
    calendarAttached: true,
    emailSignOff: "Cyphersoft",
  });
  assert.equal(email.subject, "Demo rescheduled - Eastern Hills Academy, Wednesday, 11 November 2026 at 14:00");
  assert.match(email.text, /^Hi Thandi,/);
  assert.match(email.text, /moved from Tuesday, 10 November 2026 at 14:00 to Wednesday, 11 November 2026 at 14:00/);
  assert.match(email.text, /online meeting link will be sent to you separately/);
  assert.match(email.text, /updated calendar invitation is attached/);
  assert.doesNotMatch(email.text, /View it in the CRM/);
  assert.doesNotMatch(email.text, /Changed by/);
});

test("team copies link to the CRM, say who changed it, and HTML is escaped", () => {
  const email = demoRescheduledEmail({
    recipientName: "Barry",
    organization: "St <Mary's>",
    productLabel: "",
    demoType: "Onsite",
    previousWhen: null,
    when: "Thursday",
    zone: "Africa/Johannesburg",
    changedByName: "Nthabiseng",
    online: false,
    calendarAttached: false,
    crmUrl: "https://crm.example/demos?demo=abc",
    emailSignOff: "Acme Learning",
  });
  assert.match(email.text, /has been moved to Thursday/);
  assert.match(email.text, /Changed by: Nthabiseng/);
  assert.match(email.text, /View it in the CRM: https:\/\/crm\.example\/demos\?demo=abc/);
  assert.doesNotMatch(email.text, /online meeting link/);
  assert.match(email.html, /St &lt;Mary&#39;s&gt;/);
  // Signed off with the company's own sign-off from the Company Profile.
  assert.match(email.text, /Kind regards\nAcme Learning$/);
  assert.match(email.html, /Kind regards<br>Acme Learning/);
});

test("one notice per person per reschedule", () => {
  assert.equal(
    demoRescheduledSourceRef("demo1", "barry", "2026-11-10T10:00:00.000Z"),
    "demo_rescheduled:demo1:barry:2026-11-10T10:00:00.000Z",
  );
});

test("an online demo's email carries its join link", () => {
  const email = demoRescheduledEmail({
    recipientName: "PR Strauss",
    organization: "Laerskool Louw Geldenhuys",
    productLabel: "Custom app",
    demoType: "Online",
    previousWhen: "Tuesday, 10 November 2026 at 11:00",
    when: "Friday, 13 November 2026 at 10:00",
    zone: "Africa/Johannesburg",
    changedByName: "",
    online: true,
    joinUrl: "https://meet.google.com/abc-defg-hij",
    calendarAttached: true,
    emailSignOff: "Cyphersoft",
  });
  assert.match(email.text, /Join the meeting: https:\/\/meet\.google\.com\/abc-defg-hij/);
  assert.doesNotMatch(email.text, /sent to you separately/);
  assert.match(email.html, /href="https:\/\/meet\.google\.com\/abc-defg-hij"/);
});

test("a meeting-link email gives the link without saying the demo moved", () => {
  const email = demoRescheduledEmail({
    purpose: "meeting_link",
    recipientName: "Charlene",
    organization: "Laerskool Louw Geldenhuys",
    productLabel: "Cubroid",
    demoType: "Online",
    previousWhen: null,
    when: "Thursday, 12 November 2026 at 10:00",
    zone: "Africa/Johannesburg",
    changedByName: "",
    online: true,
    joinUrl: "https://meet.google.com/xyz-abcd-efg",
    calendarAttached: true,
    emailSignOff: "Cyphersoft",
  });
  assert.equal(email.subject, "Online meeting link - Laerskool Louw Geldenhuys, Thursday, 12 November 2026 at 10:00");
  assert.match(email.text, /Here is the online meeting link for the Laerskool Louw Geldenhuys demo/);
  assert.match(email.text, /Join the meeting: https:\/\/meet\.google\.com\/xyz-abcd-efg/);
  assert.doesNotMatch(email.text, /moved/);
});
