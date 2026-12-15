// Content of the automated notification emails (lead assigned, task digest, approvals, social post
// failures, weekly pipeline, welcome, test). Pure: each builder returns NotificationEmailContent that
// emailLayout.lib.ts renders. No Convex imports, so the tests can run them.
import type { EmailBrand, EmailItem, NotificationEmailContent } from "./emailLayout.lib.ts";
import { change, type WeeklyDigestFigures } from "./ownerPortal.lib.ts";

export const NOTIFICATION_PREFERENCES = [
  "leadAssigned",
  "taskDigest",
  "taskReminders",
  "meetingReminders",
  "approvals",
  "socialFailures",
  "weeklyPipeline",
  "chatMentions",
  "ownerDigest",
] as const;
export type NotificationPreference = (typeof NOTIFICATION_PREFERENCES)[number];
export type NotificationPreferences = Record<NotificationPreference, boolean>;

export const NOTIFICATION_PREFERENCE_INFO: Record<
  NotificationPreference,
  { label: string; description: string }
> = {
  leadAssigned: {
    label: "Leads assigned to me",
    description: "When a lead, organisation or WhatsApp chat is given to you.",
  },
  taskDigest: {
    label: "Daily task digest",
    description: "Weekday mornings: your overdue tasks and tasks due today.",
  },
  taskReminders: {
    label: "Task reminders",
    description: "At the reminder time you set on a task.",
  },
  meetingReminders: {
    label: "Meeting reminders",
    description: "24 hours and 30 minutes before your meetings.",
  },
  approvals: {
    label: "Approvals",
    description: "Automations waiting for approval, and decisions on yours.",
  },
  socialFailures: {
    label: "Social post problems",
    description: "When a post you published fails on a platform.",
  },
  weeklyPipeline: {
    label: "Weekly pipeline summary",
    description: "Monday mornings: your week in numbers.",
  },
  chatMentions: {
    label: "Team Messages mentions",
    description: "When someone @mentions you or sends you a direct message you haven't read for 10 minutes.",
  },
  ownerDigest: {
    label: "Weekly owner digest",
    description: "Admins only. Monday mornings: the business in numbers and what needs attention.",
  },
};

/** Preferences only admins see (the others don't get those emails). */
export const ADMIN_ONLY_PREFERENCES: ReadonlySet<NotificationPreference> = new Set(["ownerDigest"]);

export function defaultNotificationPreferences(): NotificationPreferences {
  return Object.fromEntries(
    NOTIFICATION_PREFERENCES.map((key) => [key, true]),
  ) as NotificationPreferences;
}

/** Saved preferences merged over the defaults (a missing key means on). */
export function resolveNotificationPreferences(
  saved: Partial<NotificationPreferences> | null | undefined,
): NotificationPreferences {
  return { ...defaultNotificationPreferences(), ...(saved ?? {}) };
}

/** The email brand from the Company Profile. */
export function brandFromProfile(profile: {
  companyName: string;
  emailSignOff?: string;
  website?: string;
}): EmailBrand {
  return {
    companyName: profile.companyName?.trim() || "Cyphersoft",
    signOff: profile.emailSignOff?.trim() || profile.companyName?.trim() || "Cyphersoft",
    website: profile.website?.trim() || undefined,
  };
}

function firstName(fullName: string) {
  return fullName.trim().split(" ").filter(Boolean)[0] ?? "";
}

function greeting(fullName: string) {
  const name = firstName(fullName);
  return name ? `Hi ${name},` : "Hi,";
}

function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

export const MAX_LISTED = 20;

/** Caps a list for an email, adding a "+N more" line. */
export function capItems(items: EmailItem[], max = MAX_LISTED): EmailItem[] {
  if (items.length <= max) return items;
  return [
    ...items.slice(0, max),
    { title: `+${items.length - max} more`, detail: "Open the CRM to see them all." },
  ];
}

// ---------------------------------------------------------------------------------------------------

export type AssignmentKind = "lead" | "organization" | "whatsapp";

const ASSIGNMENT_WORDS: Record<AssignmentKind, { one: string; many: string; path: string }> = {
  lead: { one: "lead", many: "leads", path: "/leads" },
  organization: { one: "organisation", many: "organisations", path: "/organizations" },
  whatsapp: { one: "WhatsApp chat", many: "WhatsApp chats", path: "/whatsapp" },
};

export function leadAssignedEmail(input: {
  recipientName: string;
  assignedByName: string | null;
  kind: AssignmentKind;
  records: Array<{ label: string; detail?: string | null; href?: string | null }>;
  origin: string | null;
}): NotificationEmailContent {
  const words = ASSIGNMENT_WORDS[input.kind];
  const count = input.records.length;
  const what = count === 1 ? `a ${words.one}` : `${count} ${words.many}`;
  const by = input.assignedByName ? ` by ${input.assignedByName}` : "";
  const single = count === 1 ? input.records[0] : null;
  return {
    subject: single
      ? `New ${words.one} for you: ${single.label}`
      : `${count} ${words.many} assigned to you`,
    preheader: `You've been given ${what}${by}.`,
    heading:
      count === 1
        ? `A ${words.one} was assigned to you`
        : `${count} ${words.many} were assigned to you`,
    intro: [
      greeting(input.recipientName),
      `You've been given ${what}${by}. Please follow up soon.`,
    ],
    items: capItems(
      input.records.map((record) => ({
        title: record.label,
        detail: record.detail ?? null,
        href: record.href ?? null,
      })),
    ),
    button: input.origin
      ? {
          label: count === 1 && single?.href ? `Open the ${words.one}` : `Open ${words.many}`,
          href: (count === 1 && single?.href) || `${input.origin}${words.path}`,
        }
      : null,
    footerNote: "You get this email when records are assigned to you in the CRM.",
  };
}

export type DigestTask = {
  title: string;
  type: string;
  dueDate: string;
  dueTime?: string | null;
  contactName?: string | null;
  href?: string | null;
};

export function taskDigestEmail(input: {
  recipientName: string;
  todayLabel: string;
  overdue: DigestTask[];
  dueToday: DigestTask[];
  origin: string | null;
}): NotificationEmailContent {
  const toItem = (task: DigestTask, tone: EmailItem["tone"], showDate: boolean): EmailItem => ({
    title: task.title || task.type,
    detail: [
      task.type,
      showDate ? `due ${task.dueDate}` : task.dueTime ? `at ${task.dueTime}` : null,
      task.contactName,
    ]
      .filter(Boolean)
      .join(" · "),
    href: task.href ?? null,
    tone,
  });
  const parts = [
    input.overdue.length ? plural(input.overdue.length, "overdue task") : "",
    input.dueToday.length ? `${plural(input.dueToday.length, "task")} due today` : "",
  ].filter(Boolean);
  return {
    subject: `Your tasks for ${input.todayLabel}: ${parts.join(", ")}`,
    preheader: parts.join(", "),
    heading: `Your tasks for ${input.todayLabel}`,
    intro: [greeting(input.recipientName), `You have ${parts.join(" and ")}.`],
    sections: [
      ...(input.overdue.length
        ? [
            {
              heading: `Overdue (${input.overdue.length})`,
              items: capItems(input.overdue.map((t) => toItem(t, "danger", true))),
            },
          ]
        : []),
      ...(input.dueToday.length
        ? [
            {
              heading: `Due today (${input.dueToday.length})`,
              items: capItems(input.dueToday.map((t) => toItem(t, "normal", false))),
            },
          ]
        : []),
    ],
    button: input.origin ? { label: "Open my tasks", href: `${input.origin}/tasks` } : null,
    footerNote: "Sent on weekday mornings when you have tasks due.",
  };
}

export function automationApprovalEmail(input: {
  recipientName: string;
  automationName: string;
  ownerName: string;
  templateTitle: string;
  accountLabel: string;
  origin: string | null;
}): NotificationEmailContent {
  return {
    subject: `Approval needed: "${input.automationName}" by ${input.ownerName}`,
    preheader: `${input.ownerName} sent an automation for approval.`,
    heading: "An automation is waiting for your approval",
    intro: [
      greeting(input.recipientName),
      `${input.ownerName} built an automation and sent it to you to check and switch on.`,
    ],
    rows: [
      { label: "Automation", value: input.automationName },
      { label: "Type", value: input.templateTitle },
      { label: "Account", value: input.accountLabel },
    ],
    button: input.origin ? { label: "Review it", href: `${input.origin}/automations` } : null,
    footerNote: "You get this because you can approve automations (admin or sales manager).",
  };
}

export function automationStatusEmail(input: {
  recipientName: string;
  automationName: string;
  decision: "approved" | "sent_back";
  reviewerName: string;
  note?: string | null;
  origin: string | null;
}): NotificationEmailContent {
  const approved = input.decision === "approved";
  return {
    subject: approved
      ? `Switched on: "${input.automationName}"`
      : `Changes requested: "${input.automationName}"`,
    preheader: approved
      ? `${input.reviewerName} switched your automation on.`
      : `${input.reviewerName} sent your automation back.`,
    heading: approved ? "Your automation is live" : "Your automation needs changes",
    intro: [
      greeting(input.recipientName),
      approved
        ? `${input.reviewerName} approved "${input.automationName}" and switched it on. It's replying to people now.`
        : `${input.reviewerName} sent "${input.automationName}" back to draft.`,
    ],
    rows: !approved && input.note?.trim() ? [{ label: "Note", value: input.note.trim() }] : [],
    button: input.origin
      ? {
          label: approved ? "See its activity" : "Edit the automation",
          href: `${input.origin}/automations`,
        }
      : null,
    footerNote: "You get this when someone reviews an automation you built.",
  };
}

export function socialFailureEmail(input: {
  recipientName: string;
  postExcerpt: string;
  status: "failed" | "partial";
  failures: Array<{ platform: string; error?: string | null }>;
  postId: string;
  origin: string | null;
}): NotificationEmailContent {
  const partial = input.status === "partial";
  const platforms = input.failures.map((f) => f.platform).join(", ");
  return {
    subject: partial
      ? `Your post didn't publish on ${platforms}`
      : "Your social post failed to publish",
    preheader: partial
      ? `Published on some platforms, failed on ${platforms}.`
      : "None of the platforms accepted the post.",
    heading: partial ? "Your post partly failed" : "Your post failed to publish",
    intro: [
      greeting(input.recipientName),
      partial
        ? "Your post went out on some platforms but not all of them."
        : "Your post couldn't be published.",
      `"${input.postExcerpt}"`,
    ],
    items: input.failures.map((failure) => ({
      title: failure.platform,
      detail: failure.error || "No reason given.",
      tone: "danger" as const,
    })),
    button: input.origin
      ? {
          label: "Open the post",
          href: `${input.origin}/social?tab=posts&edit=${encodeURIComponent(input.postId)}`,
        }
      : null,
    footerNote: "You can retry the failed platforms from the post in Social Media.",
  };
}

export type PipelineStats = {
  newLeads: number;
  ownedLeads: number;
  openDeals: number;
  openDealValue: number;
  dealsWon: number;
  dealsWonValue: number;
  dealsLost: number;
  tasksCompleted: number;
  tasksOverdue: number;
  demosCompleted: number;
  demosUpcoming: number;
};

export function formatRand(value: number) {
  // Spaces between thousands (South African style), independent of the runtime's locale data.
  const digits = String(Math.abs(Math.round(value)));
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${value < 0 ? "-" : ""}R ${grouped}`;
}

function statsRows(stats: PipelineStats) {
  return [
    { label: "New leads this week", value: String(stats.newLeads) },
    { label: "Leads you own", value: String(stats.ownedLeads) },
    { label: "Open deals", value: `${stats.openDeals} (${formatRand(stats.openDealValue)})` },
    {
      label: "Deals won this week",
      value: `${stats.dealsWon} (${formatRand(stats.dealsWonValue)})`,
    },
    { label: "Deals lost this week", value: String(stats.dealsLost) },
    { label: "Tasks completed this week", value: String(stats.tasksCompleted) },
    { label: "Overdue tasks", value: String(stats.tasksOverdue) },
    { label: "Demos given this week", value: String(stats.demosCompleted) },
    { label: "Demos in the next 7 days", value: String(stats.demosUpcoming) },
  ];
}

export function weeklyPipelineEmail(input: {
  recipientName: string;
  weekLabel: string;
  stats: PipelineStats;
  team?: Array<{ name: string; stats: PipelineStats }>;
  origin: string | null;
}): NotificationEmailContent {
  const s = input.stats;
  return {
    subject: `Your week in the CRM (${input.weekLabel}): ${plural(s.newLeads, "new lead")}, ${plural(s.dealsWon, "deal")} won`,
    preheader: `${plural(s.newLeads, "new lead")}, ${plural(s.dealsWon, "deal")} won, ${plural(s.tasksOverdue, "overdue task")}.`,
    heading: `Your week: ${input.weekLabel}`,
    intro: [greeting(input.recipientName), "Here's how last week went and what's coming up."],
    rows: statsRows(s),
    sections: input.team?.length
      ? [
          {
            heading: "Your team",
            items: input.team.map((member) => ({
              title: member.name,
              detail: `${member.stats.newLeads} new leads · ${member.stats.dealsWon} won (${formatRand(member.stats.dealsWonValue)}) · ${member.stats.openDeals} open deals · ${member.stats.tasksOverdue} overdue tasks · ${member.stats.demosUpcoming} demos coming up`,
              tone: member.stats.tasksOverdue > 10 ? ("warning" as const) : ("normal" as const),
            })),
          },
        ]
      : [],
    button: input.origin ? { label: "Open the dashboard", href: `${input.origin}/` } : null,
    footerNote: "Sent every Monday morning.",
  };
}

function versus(current: number, previous: number, money: boolean) {
  const shown = money ? formatRand(current) : String(current);
  const delta = change(current, previous);
  if (delta === null) return previous === 0 && current > 0 ? `${shown} (new)` : shown;
  const arrow = delta > 0 ? "▲" : delta < 0 ? "▼" : "•";
  return `${shown} (${arrow} ${Math.abs(Math.round(delta * 100))}% vs the week before)`;
}

/** Monday email for admins (owners): last week against the week before, and what needs attention. */
export function ownerDigestEmail(input: {
  recipientName: string;
  weekLabel: string;
  figures: WeeklyDigestFigures;
  origin: string | null;
}): NotificationEmailContent {
  const { current: c, previous: p, balances, revenueTarget, attention } = input.figures;
  const rows = [
    { label: "Revenue invoiced", value: versus(c.revenue, p.revenue, true) },
    { label: "Cash collected", value: versus(c.cash, p.cash, true) },
    { label: "New leads", value: versus(c.newLeads, p.newLeads, false) },
    { label: "Deals won", value: `${versus(c.dealsWon, p.dealsWon, false)} · ${formatRand(c.dealsWonValue)}` },
    { label: "Quotes sent", value: `${versus(c.quotesSent, p.quotesSent, false)} · ${formatRand(c.quotesSentValue)}` },
    { label: "Open pipeline", value: `${balances.openDealCount} deals · ${formatRand(balances.openPipelineValue)}` },
    {
      label: "Money owed to you",
      value: `${formatRand(balances.outstandingZar)}${balances.overdueZar > 0 ? ` (${formatRand(balances.overdueZar)} overdue)` : ""}`,
    },
  ];
  if (revenueTarget) {
    const status =
      revenueTarget.status === "achieved"
        ? "target reached"
        : revenueTarget.status === "on_pace"
          ? "on pace"
          : `behind pace by ${formatRand(revenueTarget.gap)}`;
    rows.push({
      label: "This month vs target",
      value: `${formatRand(revenueTarget.actual)} of ${formatRand(revenueTarget.target)} (${status})`,
    });
  }
  const items: EmailItem[] = attention.slice(0, 5).map((group) => ({
    title: `${group.label}: ${group.total}`,
    detail: group.items
      .slice(0, 3)
      .map((item) => item.title)
      .join(" · "),
    tone: group.kind === "overdue_invoice" ? ("danger" as const) : ("warning" as const),
  }));
  return {
    subject: `Your business last week (${input.weekLabel}): ${formatRand(c.revenue)} invoiced, ${plural(c.dealsWon, "deal")} won`,
    preheader: `${formatRand(c.cash)} collected, ${plural(c.newLeads, "new lead")}, ${formatRand(balances.overdueZar)} overdue.`,
    heading: `Your business: ${input.weekLabel}`,
    intro: [greeting(input.recipientName), "Here's how the business did last week."],
    rows,
    sections: [
      {
        heading: "Needs your attention",
        items,
        emptyText: "Nothing needs your attention right now.",
      },
    ],
    button: input.origin ? { label: "Open the Owner Portal", href: `${input.origin}/owner` } : null,
    footerNote: "Sent to admins every Monday morning. Turn it off in Settings > Notifications.",
  };
}

/** Welcome email when a user's email address is first set up. Never includes a password. */
export function welcomeEmail(input: {
  recipientName: string;
  username: string;
  companyName: string;
  origin: string | null;
}): NotificationEmailContent {
  return {
    subject: `Welcome to the ${input.companyName} CRM`,
    preheader: "Your CRM emails will arrive at this address.",
    heading: `Welcome, ${firstName(input.recipientName) || input.recipientName}!`,
    intro: [
      `Your email address is now set up in the ${input.companyName} CRM. Reminders, assigned leads, your daily task digest and weekly summary will arrive here.`,
      "Sign in with your username. If you don't know your password yet, ask your administrator.",
    ],
    rows: [{ label: "Username", value: input.username }],
    button: input.origin ? { label: "Sign in to the CRM", href: `${input.origin}/` } : null,
    footerNote: "You can choose which emails you get in Settings > Notifications.",
  };
}

export function testNotificationEmail(input: {
  recipientName: string;
  fromAddress: string;
}): NotificationEmailContent {
  return {
    subject: "Test email from your CRM",
    heading: "Your notification emails are working",
    intro: [
      greeting(input.recipientName),
      `This test was sent from ${input.fromAddress}. Your reminders and notifications will look like this.`,
    ],
    footerNote: "You asked for this test in Settings > Notifications.",
  };
}

/** "Tuesday 8 December" for a YYYY-MM-DD day key. */
export function dayLabel(dayKey: string) {
  const [year, month, day] = dayKey.split("-").map(Number);
  if (!year || !month || !day) return dayKey;
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const months = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  return `${weekdays[date.getUTCDay()]} ${day} ${months[month - 1]}`;
}

/** ISO week label like "1–7 Dec 2026" for the week before `now` (Monday to Sunday). */
export function previousWeekLabel(now: Date) {
  const day = (now.getUTCDay() + 6) % 7; // Monday = 0
  const thisMonday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day),
  );
  const start = new Date(thisMonday.getTime() - 7 * 86_400_000);
  const end = new Date(thisMonday.getTime() - 86_400_000);
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const fmt = (d: Date, withYear: boolean) =>
    `${d.getUTCDate()} ${months[d.getUTCMonth()]}${withYear ? ` ${d.getUTCFullYear()}` : ""}`;
  return `${fmt(start, false)} – ${fmt(end, true)}`;
}

export function chatMentionEmail(input: {
  recipientName: string;
  authorName: string;
  where: string;
  isDirect: boolean;
  preview: string;
  path: string;
  origin: string | null;
}): NotificationEmailContent {
  const subject = input.isDirect
    ? `${input.authorName} sent you a message`
    : `${input.authorName} mentioned you in ${input.where}`;
  return {
    subject,
    preheader: input.preview,
    heading: input.isDirect ? "You have a new direct message" : "You were mentioned in Team Messages",
    intro: [
      greeting(input.recipientName),
      input.isDirect
        ? `${input.authorName} sent you a message in Team Messages that you haven't read yet.`
        : `${input.authorName} mentioned you in ${input.where} and you haven't read it yet.`,
    ],
    sections: [{ paragraphs: [`"${input.preview}"`] }],
    button: input.origin ? { label: "Open in CRM", href: `${input.origin}${input.path}` } : null,
    footerNote: "Turn these emails off in Settings > Notifications (Team Messages mentions).",
  };
}
