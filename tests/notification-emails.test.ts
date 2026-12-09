import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_EMAIL_BRAND,
  EXTRA_CONTENT_SLOT,
  escapeHtml,
  notificationSettingsUrl,
  renderNotificationEmail,
  safeHref,
} from "../convex/emailLayout.lib.ts";
import {
  MAX_LISTED,
  automationApprovalEmail,
  automationStatusEmail,
  brandFromProfile,
  capItems,
  formatRand,
  leadAssignedEmail,
  previousWeekLabel,
  resolveNotificationPreferences,
  socialFailureEmail,
  taskDigestEmail,
  weeklyPipelineEmail,
  welcomeEmail,
  type PipelineStats,
} from "../convex/notificationEmails.lib.ts";

const brand = {
  companyName: "Cyphersoft",
  signOff: "The Cyphersoft team",
  website: "https://cypher-soft.co.za",
};

test("the layout escapes content, renders the button, settings link and a plain-text version", () => {
  const email = renderNotificationEmail(
    {
      subject: "Hello <b>",
      heading: "Title <script>",
      intro: ["Hi Thandi,", "Line & more"],
      rows: [{ label: "Due", value: "2 Nov <14:30>" }],
      items: [
        { title: "Call <Acme>", detail: "Call · Jane", href: "https://crm.example/tasks?task=1" },
      ],
      button: { label: "Open", href: "https://crm.example/tasks" },
      footerNote: "Why you got this",
    },
    brand,
    { settingsUrl: notificationSettingsUrl("https://crm.example") },
  );
  assert.equal(email.subject, "Hello <b>");
  assert.match(email.html, /Title &lt;script&gt;/);
  assert.doesNotMatch(email.html, /<script>/);
  assert.match(email.html, /Call &lt;Acme&gt;/);
  assert.match(email.html, /href="https:\/\/crm\.example\/tasks"/);
  assert.match(email.html, /href="https:\/\/crm\.example\/settings\?section=notifications"/);
  assert.match(email.html, /cypher-soft\.co\.za/);
  assert.ok(email.html.includes(EXTRA_CONTENT_SLOT));
  assert.match(email.text, /^Hi Thandi,\n\nLine & more/);
  assert.match(email.text, /Due: 2 Nov <14:30>/);
  assert.match(
    email.text,
    /- Call <Acme> \(Call · Jane\)\n {2}https:\/\/crm\.example\/tasks\?task=1/,
  );
  assert.match(email.text, /Open: https:\/\/crm\.example\/tasks/);
  assert.match(
    email.text,
    /Manage your notification emails: https:\/\/crm\.example\/settings\?section=notifications/,
  );
  assert.match(email.text, /The Cyphersoft team$/);
});

test("unsafe links are dropped and the heading opens the text when there is no greeting", () => {
  assert.equal(safeHref("javascript:alert(1)"), null);
  assert.equal(safeHref(" https://x.example "), "https://x.example");
  const email = renderNotificationEmail(
    { subject: "S", heading: "Only heading", button: { label: "Bad", href: "javascript:x" } },
    DEFAULT_EMAIL_BRAND,
  );
  assert.doesNotMatch(email.html, /javascript:/);
  assert.match(email.text, /^Only heading/);
  assert.equal(escapeHtml(`"'&`), "&quot;&#39;&amp;");
  assert.equal(notificationSettingsUrl(null), null);
});

test("preferences default to on and saved values win", () => {
  const prefs = resolveNotificationPreferences({ taskDigest: false });
  assert.equal(prefs.taskDigest, false);
  assert.equal(prefs.leadAssigned, true);
  assert.equal(resolveNotificationPreferences(null).weeklyPipeline, true);
  assert.deepEqual(brandFromProfile({ companyName: " Acme ", emailSignOff: "", website: "" }), {
    companyName: "Acme",
    signOff: "Acme",
    website: undefined,
  });
});

test("lead assigned: one record links to it, many are listed and capped", () => {
  const one = leadAssignedEmail({
    recipientName: "Thandi Mokoena",
    assignedByName: "Barry",
    kind: "lead",
    records: [
      {
        label: "Jane Doe",
        detail: "Rosebank High · New",
        href: "https://crm.example/leads?lead=l1",
      },
    ],
    origin: "https://crm.example",
  });
  assert.equal(one.subject, "New lead for you: Jane Doe");
  assert.deepEqual(one.button, {
    label: "Open the lead",
    href: "https://crm.example/leads?lead=l1",
  });
  assert.match(one.intro?.[1] ?? "", /by Barry/);

  const records = Array.from({ length: 25 }, (_, i) => ({ label: `Org ${i + 1}` }));
  const many = leadAssignedEmail({
    recipientName: "T",
    assignedByName: null,
    kind: "organization",
    records,
    origin: "https://crm.example",
  });
  assert.equal(many.subject, "25 organisations assigned to you");
  assert.equal(many.items?.length, MAX_LISTED + 1);
  assert.equal(many.items?.at(-1)?.title, "+5 more");
  assert.equal(many.button?.href, "https://crm.example/organizations");
  assert.equal(capItems([{ title: "a" }]).length, 1);
});

test("task digest groups overdue and due-today tasks", () => {
  const email = taskDigestEmail({
    recipientName: "Tubs",
    todayLabel: "Tuesday 8 December",
    overdue: [{ title: "Send quote", type: "Email", dueDate: "1 Dec 2026", contactName: "Jane" }],
    dueToday: [
      { title: "Call back", type: "Call", dueDate: "8 Dec 2026", dueTime: "10:00" },
      { title: "Demo prep", type: "To-do", dueDate: "8 Dec 2026" },
    ],
    origin: "https://crm.example",
  });
  assert.equal(
    email.subject,
    "Your tasks for Tuesday 8 December: 1 overdue task, 2 tasks due today",
  );
  assert.equal(email.sections?.[0].heading, "Overdue (1)");
  assert.equal(email.sections?.[0].items?.[0].tone, "danger");
  assert.match(email.sections?.[0].items?.[0].detail ?? "", /due 1 Dec 2026/);
  assert.equal(email.sections?.[1].heading, "Due today (2)");
  assert.match(email.sections?.[1].items?.[0].detail ?? "", /at 10:00/);
  const onlyToday = taskDigestEmail({
    recipientName: "T",
    todayLabel: "Mon",
    overdue: [],
    dueToday: [{ title: "x", type: "Call", dueDate: "d" }],
    origin: null,
  });
  assert.equal(onlyToday.sections?.length, 1);
  assert.equal(onlyToday.button, null);
});

test("automation approval and decision emails", () => {
  const ask = automationApprovalEmail({
    recipientName: "Manager",
    automationName: "Price replies",
    ownerName: "Thandi",
    templateTitle: "Auto-reply to messages",
    accountLabel: "WhatsApp · Main",
    origin: "https://crm.example",
  });
  assert.equal(ask.subject, 'Approval needed: "Price replies" by Thandi');
  assert.equal(ask.button?.href, "https://crm.example/automations");
  const back = automationStatusEmail({
    recipientName: "Thandi",
    automationName: "Price replies",
    decision: "sent_back",
    reviewerName: "Barry",
    note: "Shorter please",
    origin: null,
  });
  assert.equal(back.subject, 'Changes requested: "Price replies"');
  assert.deepEqual(back.rows, [{ label: "Note", value: "Shorter please" }]);
  const on = automationStatusEmail({
    recipientName: "Thandi",
    automationName: "Price replies",
    decision: "approved",
    reviewerName: "Barry",
    note: "x",
    origin: null,
  });
  assert.equal(on.subject, 'Switched on: "Price replies"');
  assert.deepEqual(on.rows, []);
});

test("social failure lists each failed platform", () => {
  const email = socialFailureEmail({
    recipientName: "Ann",
    postExcerpt: "Open day!",
    status: "partial",
    failures: [{ platform: "Instagram", error: "Image too large" }, { platform: "TikTok" }],
    postId: "p1",
    origin: "https://crm.example",
  });
  assert.equal(email.subject, "Your post didn't publish on Instagram, TikTok");
  assert.deepEqual(
    email.items?.map((item) => [item.title, item.detail]),
    [
      ["Instagram", "Image too large"],
      ["TikTok", "No reason given."],
    ],
  );
  assert.equal(email.button?.href, "https://crm.example/social?tab=posts&edit=p1");
});

test("weekly pipeline shows the numbers and the team for managers", () => {
  const stats: PipelineStats = {
    newLeads: 4,
    ownedLeads: 30,
    openDeals: 3,
    openDealValue: 125000,
    dealsWon: 1,
    dealsWonValue: 45000.4,
    dealsLost: 0,
    tasksCompleted: 12,
    tasksOverdue: 2,
    demosCompleted: 1,
    demosUpcoming: 2,
  };
  const email = weeklyPipelineEmail({
    recipientName: "Thandi",
    weekLabel: "30 Nov – 6 Dec 2026",
    stats,
    origin: null,
  });
  assert.equal(
    email.subject,
    "Your week in the CRM (30 Nov – 6 Dec 2026): 4 new leads, 1 deal won",
  );
  assert.ok(email.rows?.some((row) => row.label === "Open deals" && row.value === "3 (R 125 000)"));
  assert.equal(email.sections?.length, 0);
  const manager = weeklyPipelineEmail({
    recipientName: "Boss",
    weekLabel: "w",
    stats,
    team: [{ name: "Thandi", stats }],
    origin: null,
  });
  assert.equal(manager.sections?.[0].heading, "Your team");
  assert.equal(formatRand(1234567.6), "R 1 234 568");
  assert.equal(previousWeekLabel(new Date("2026-12-07T05:30:00Z")), "30 Nov – 6 Dec 2026");
});

test("the welcome email never contains a password", () => {
  const email = welcomeEmail({
    recipientName: "New Person",
    username: "newp",
    companyName: "Cyphersoft",
    origin: "https://crm.example",
  });
  const rendered = renderNotificationEmail(email, brand);
  assert.equal(email.subject, "Welcome to the Cyphersoft CRM");
  assert.match(rendered.text, /Username: newp/);
  assert.doesNotMatch(rendered.text.toLowerCase(), /password:/);
  assert.match(rendered.text, /ask your administrator/);
});
