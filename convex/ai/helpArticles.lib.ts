// "How do I…" help for the AI assistant. Import-free so Node tests can load it.
// Steps use the exact on-screen labels (verified against the UI). Each article names what the user
// needs to be allowed to do; articles they can't use are never offered. `target` names an element
// marked with data-assistant-target="…" so the assistant can open the page and highlight it.

export type HelpRequirement =
  | "any"
  | "leads_view"
  | "leads_create"
  | "leads_edit"
  | "tasks_view"
  | "tasks_create"
  | "calendar_edit"
  | "quotes_view"
  | "deals_view"
  | "demos_edit"
  | "admin";

export type HelpTarget = {
  id: string;
  route: string;
  label: string;
  requires: HelpRequirement;
};

/** Elements the assistant can point at. Each id is a data-assistant-target attribute in the UI. */
export const HELP_TARGETS: readonly HelpTarget[] = [
  { id: "leads-new", route: "/leads", label: "New lead", requires: "leads_create" },
  { id: "leads-import", route: "/leads", label: "Import", requires: "leads_create" },
  { id: "tasks-new", route: "/tasks", label: "New task", requires: "tasks_create" },
  { id: "calendar-integrations", route: "/calendar", label: "Integrations", requires: "calendar_edit" },
  { id: "quotes-new", route: "/quotes", label: "New quote", requires: "quotes_view" },
  { id: "deals-kanban", route: "/deals", label: "Kanban", requires: "deals_view" },
  { id: "demos-schedule", route: "/demos", label: "Schedule demo", requires: "demos_edit" },
  { id: "settings-my-profile", route: "/settings", label: "My profile", requires: "any" },
  { id: "settings-users", route: "/settings", label: "User management", requires: "admin" },
  { id: "global-search", route: "/", label: "Search the CRM", requires: "any" },
  { id: "ask-ai", route: "/", label: "Ask AI", requires: "any" },
];

export type HelpArticle = {
  id: string;
  title: string;
  keywords: string[];
  requires: HelpRequirement;
  steps: string[];
  target?: string;
  tip?: string;
};

export const HELP_ARTICLES: readonly HelpArticle[] = [
  {
    id: "create-lead",
    title: "Create a lead",
    keywords: ["lead", "new lead", "add lead", "prospect", "create"],
    requires: "leads_create",
    target: "leads-new",
    steps: [
      "Open Leads in the sidebar.",
      "Click **New lead** (top right).",
      "Fill in the required fields: First Name, Last Name, Organization and Email.",
      "Optionally add Phone, Mobile, Lead Source, Region, Tag and a first note. Lead Owner defaults to you.",
      "Click **Create lead**.",
    ],
    tip: "You can also ask me: \"Create a lead for Jane Smith at Acme, jane@acme.co.za\".",
  },
  {
    id: "import-leads",
    title: "Import leads from a spreadsheet",
    keywords: ["import", "csv", "excel", "xlsx", "upload", "bulk", "spreadsheet"],
    requires: "leads_create",
    target: "leads-import",
    steps: [
      "Open Leads.",
      "Click **Import**.",
      "Click **Download template** if you need the right column layout.",
      "Click **Select file** and choose a CSV, XLSX or XLS file (up to 10 MB).",
      "Check the preview, then click **Import N rows**.",
    ],
  },
  {
    id: "log-call-note",
    title: "Log a call or add a note on a lead",
    keywords: ["call", "log call", "note", "add note", "contacted"],
    requires: "leads_edit",
    steps: [
      "Open Leads and click the lead's name to open it.",
      "To log a call, click **Add Call** in the action buttons. One click logs one call.",
      "To add a note, type in the Lead notes box and click **Add note**.",
    ],
    tip: "Archived leads can't be changed; restore them first.",
  },
  {
    id: "schedule-meeting",
    title: "Schedule a meeting with a lead",
    keywords: ["meeting", "google meet", "zoom", "schedule", "invite", "book meeting"],
    requires: "calendar_edit",
    steps: [
      "Open Leads and click the lead to open it.",
      "Click **Schedule Meeting**. The title is filled in as \"Meeting with <company>\" and the lead is added as a guest.",
      "Choose Date, Time and Duration, and how people will join: Google Meet, Zoom or No video link.",
      "Leave **Send email invitations** on to email the guests, then click **Create meeting**.",
    ],
    tip: "Google Meet and Zoom need your account connected first (Calendar → Integrations). Or ask me: \"Schedule a Google Meet at 12:30 tomorrow with this lead\".",
  },
  {
    id: "connect-google",
    title: "Connect Google Calendar / Google Meet",
    keywords: ["connect", "google", "calendar", "integration", "meet", "zoom", "oauth"],
    requires: "calendar_edit",
    target: "calendar-integrations",
    steps: [
      "Open Calendar in the sidebar.",
      "Click **Integrations** at the top.",
      "Next to Google Meet (or Zoom), click **Connect** and sign in with your work account.",
      "When you return, you'll see \"Google Meet connected\".",
    ],
    tip: "If it says Reconnect required, click **Reconnect** and sign in again.",
  },
  {
    id: "create-task",
    title: "Create a task and mark it done",
    keywords: ["task", "to do", "todo", "follow up", "follow-up", "reminder", "done", "complete"],
    requires: "tasks_create",
    target: "tasks-new",
    steps: [
      "Open Tasks in the sidebar.",
      "Click **New task**.",
      "Fill in Title, Type, Priority and Owner; add a Due date and time if you want a reminder.",
      "Click **Save**.",
      "To finish a task, click **Complete** on its card (Kanban) or **Done** on its row (List).",
    ],
    tip: "From a lead, use **Create Task** in the lead's action buttons. Or ask me to open a task for you.",
  },
  {
    id: "create-quote",
    title: "Create and send a quote",
    keywords: ["quote", "quotation", "proposal", "pdf", "send quote", "invoice"],
    requires: "quotes_view",
    target: "quotes-new",
    steps: [
      "Open Quotes and click **New quote** (or use **Create Quote** on a lead that has an opportunity).",
      "Choose the Organization and Opportunity, add products with **Add product** and **Add line**, then set shipping and tax.",
      "Click **Save quote**.",
      "Send it for approval with **Send for Review** if you're not a manager. A Sales Manager or Admin approves it.",
      "Once approved, open the quote's ⋯ menu, click **Send**, then **Send PDF**.",
    ],
  },
  {
    id: "move-deal",
    title: "Move a deal to another stage",
    keywords: ["deal", "stage", "kanban", "pipeline", "drag", "move"],
    requires: "deals_view",
    target: "deals-kanban",
    steps: [
      "Open Deals (Kanban) in the sidebar and make sure the **Kanban** view is selected.",
      "Drag the deal card into the new stage column.",
      "Or open the card's ⋯ menu and choose **Update stage**.",
    ],
    tip: "Proforma invoice, Closed Won and Closed lost can't be reached by dragging; use the deal itself (Closed lost asks for a loss reason).",
  },
  {
    id: "whatsapp",
    title: "Send a WhatsApp follow-up to a lead",
    keywords: ["whatsapp", "message", "chat", "text"],
    requires: "leads_view",
    steps: [
      "Open Leads and click the lead to open it.",
      "Click **Chat on WhatsApp**. WhatsApp opens in a new tab and the contact is logged on the lead.",
    ],
    tip: "If you see \"WhatsApp unavailable\", the lead has no valid mobile number yet. Bulk WhatsApp messages are on the WhatsApp page.",
  },
  {
    id: "book-demo",
    title: "Book a demo for a lead",
    keywords: ["demo", "book demo", "presentation"],
    requires: "demos_edit",
    target: "demos-schedule",
    steps: [
      "Open Leads and click the lead to open it.",
      "Scroll to **Book a demo**, choose Demo date, Demo time, Demo type and Product.",
      "Click **Book demo**. Online demos get a meeting link automatically when a Google Meet or Zoom account is connected.",
    ],
    tip: "You can also go to Demos and click **Schedule demo**.",
  },
  {
    id: "archive-lead",
    title: "Archive a lead",
    keywords: ["archive", "lost", "disqualify", "remove lead", "delete lead"],
    requires: "leads_edit",
    steps: [
      "Open Leads and click the lead to open it.",
      "Click **Archive**, choose a Reason for Loss, then click **Archive** again.",
      "To undo, open the archived lead and click **Restore**.",
    ],
  },
  {
    id: "change-password",
    title: "Change my password or profile",
    keywords: ["password", "profile", "name", "username", "account"],
    requires: "any",
    target: "settings-my-profile",
    steps: [
      "Open Settings and click **My profile**.",
      "Edit your name and click **Save changes**.",
      "Under Change password, enter your current password and the new one twice (at least 8 characters), then click **Update password**.",
    ],
  },
  {
    id: "add-user",
    title: "Add a new user",
    keywords: ["user", "add user", "new user", "invite", "staff", "account", "profile"],
    requires: "admin",
    target: "settings-users",
    steps: [
      "Open Settings and click **User management**.",
      "Click **Add user**.",
      "Enter Full name, Username, a Temporary password (at least 8 characters) and their Profile (role).",
      "Click **Create user** and share the temporary password with them.",
    ],
  },
  {
    id: "global-search",
    title: "Find anything with search",
    keywords: ["search", "find", "look up", "where is"],
    requires: "any",
    target: "global-search",
    steps: [
      "Click the search box at the top of any page (\"Search the CRM…\").",
      "Type at least 2 characters of a name, company, email, phone or number.",
      "Use the arrow keys and Enter, or click, to open a result.",
    ],
  },
  {
    id: "use-assistant",
    title: "Use the AI assistant",
    keywords: ["assistant", "ai", "voice", "microphone", "ask ai"],
    requires: "any",
    target: "ask-ai",
    steps: [
      "Click **Ask AI** at the top (or press Ctrl+J), or use the round button at the bottom right for a quick chat.",
      "Type a request, or tap the microphone and speak, then check the text and send.",
      "When I suggest a change, review the card and click **Approve** or **Cancel**. Nothing is saved without your approval.",
    ],
  },
];

export type HelpAccess = Record<HelpRequirement, boolean>;

function allowed(requires: HelpRequirement, access: HelpAccess) {
  return requires === "any" || access[requires] === true;
}

/** Help articles this user may see, best match first (by title and keyword overlap). */
export function findHelpArticles(query: string, access: HelpAccess, limit = 3): HelpArticle[] {
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2);
  const scored = HELP_ARTICLES.filter((article) => allowed(article.requires, access))
    .map((article) => {
      const haystack = `${article.title} ${article.keywords.join(" ")}`.toLowerCase();
      const phraseHits = article.keywords.filter((keyword) => query.toLowerCase().includes(keyword)).length;
      const wordHits = words.filter((word) => haystack.includes(word)).length;
      return { article, score: phraseHits * 3 + wordHits };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.article.title.localeCompare(b.article.title));
  return scored.slice(0, limit).map((entry) => entry.article);
}

/** A target the user may be shown, or null (unknown target or not allowed for their role). */
export function resolveHelpTarget(targetId: string, access: HelpAccess): HelpTarget | null {
  const target = HELP_TARGETS.find((entry) => entry.id === targetId);
  return target && allowed(target.requires, access) ? target : null;
}

export function helpTargetIds() {
  return HELP_TARGETS.map((target) => target.id);
}
