import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  ListTodo,
  Loader2,
  MousePointerClick,
  Pencil,
  Search,
  UserPlus,
  Video,
} from "lucide-react";
import type { ChartSpec } from "../../../../convex/ai/charts.lib";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AssistantChart } from "./assistant-chart";
import { highlightAssistantTarget } from "./highlight-target";

/** The fields of an AI SDK tool UI part that the cards use (the part's type is `tool-<name>`). */
export type ToolPartView = {
  type: string;
  toolCallId: string;
  state:
    | "input-streaming"
    | "input-available"
    | "approval-requested"
    | "approval-responded"
    | "output-available"
    | "output-error"
    | "output-denied";
  input?: unknown;
  output?: unknown;
  errorText?: string;
  approval?: { id: string; approved?: boolean };
};

const TOOL_LABELS: Record<string, { working: string; confirm: string; icon: typeof Search }> = {
  search_leads: { working: "Searching leads", confirm: "", icon: Search },
  get_lead: { working: "Opening the lead", confirm: "", icon: Search },
  create_lead: { working: "Creating the lead", confirm: "Create this lead?", icon: UserPlus },
  create_task: { working: "Creating the task", confirm: "Create this task?", icon: ListTodo },
  update_task: { working: "Saving the task", confirm: "Make these changes to the task?", icon: Pencil },
  update_lead: { working: "Saving the lead", confirm: "Make these changes to the lead?", icon: Pencil },
  search_tasks: { working: "Looking up tasks", confirm: "", icon: Search },
  get_calendar: { working: "Checking the calendar", confirm: "", icon: CalendarClock },
  search_crm: { working: "Searching the CRM", confirm: "", icon: Search },
  list_records: { working: "Looking that up", confirm: "", icon: Search },
  get_record: { working: "Opening the record", confirm: "", icon: Search },
  get_overview: { working: "Getting the numbers", confirm: "", icon: Search },
  get_activity: { working: "Adding up activity", confirm: "", icon: Search },
  schedule_meeting: { working: "Booking the meeting", confirm: "Book this Google Meet?", icon: Video },
  show_chart: { working: "Building the chart", confirm: "", icon: Search },
  get_help_article: { working: "Looking up the steps", confirm: "", icon: Search },
  show_me: { working: "Finding it on screen", confirm: "", icon: Search },
};

type Row = [label: string, value: unknown];
type Obj = Record<string, unknown>;

function asObj(value: unknown): Obj {
  return value && typeof value === "object" ? (value as Obj) : {};
}

function str(value: unknown) {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

function confirmationRows(toolName: string, input: Obj): Row[] {
  switch (toolName) {
    case "create_lead":
      return [
        ["Name", [input.firstName, input.lastName].filter(Boolean).join(" ")],
        ["Company", input.company],
        ["Email", input.email],
        ["Phone", input.mobile || input.phone],
        ["Job title", input.title],
        ["Source", input.leadSource],
        ["Region", input.state],
        ["Owner", input.leadOwner || "You"],
        ["Description", input.description],
      ];
    case "create_task":
      return [
        ["Title", input.title],
        ["Type", input.type || "Follow-up"],
        ["Priority", input.priority || "Medium"],
        ["Due", [input.dueDate, input.dueTime].filter(Boolean).join(" at ")],
        ["Assigned to", input.ownerName || "You"],
        ["Linked lead", input.leadId ? "Yes" : "No"],
        ["Details", input.description],
      ];
    case "schedule_meeting":
      return [
        ["When", [input.date, input.time].filter(Boolean).join(" at ")],
        ["Length", `${str(input.durationMinutes) || 30} minutes`],
        ["Where", "Google Meet (invitation emailed to the lead)"],
        ["Notes", input.notes],
      ];
    case "update_task":
      return [
        ["Title", input.title],
        ["Due date", input.dueDate],
        ["Due time", input.dueTime === "" ? "No time" : input.dueTime],
        ["Priority", input.priority],
        ["Status", input.status],
        ["Type", input.type],
        ["Assign to", input.ownerName],
        ["Details", input.description],
      ];
    case "update_lead":
      return [
        ["First name", input.firstName],
        ["Last name", input.lastName],
        ["Company", input.company],
        ["Email", input.email],
        ["Phone", input.phone],
        ["Mobile", input.mobile],
        ["Job title", input.title],
        ["Source", input.leadSource],
        ["Status", input.leadStatus],
        ["Industry", input.industry],
        ["Region", input.state],
        ["Address", input.streetAddress],
        ["Tag", input.tag],
        ["Lead Owner", input.leadOwner],
      ];
    default:
      return Object.entries(input);
  }
}

function Rows({ rows }: { rows: Row[] }) {
  const visible = rows.filter(([, value]) => str(value).trim());
  return (
    <dl className="grid grid-cols-[96px_1fr] gap-x-3 gap-y-1 text-xs">
      {visible.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="break-words font-medium text-foreground">{str(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function CardShell({
  tone = "default",
  icon: Icon,
  title,
  children,
}: {
  tone?: "default" | "success" | "danger" | "muted";
  icon: typeof Search;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "space-y-2 rounded-lg border p-3",
        tone === "default" && "border-primary/25 bg-primary/5",
        tone === "success" && "border-emerald-200 bg-emerald-50/70",
        tone === "danger" && "border-destructive/30 bg-destructive/5",
        tone === "muted" && "border-border bg-muted/40",
      )}
    >
      <div className="flex items-center gap-2 text-sm font-medium">
        <Icon
          className={cn(
            "h-4 w-4",
            tone === "success" && "text-emerald-600",
            tone === "danger" && "text-destructive",
            tone === "default" && "text-primary",
            tone === "muted" && "text-muted-foreground",
          )}
        />
        {title}
      </div>
      {children}
    </div>
  );
}

function OpenLink({ to, label = "Open" }: { to: unknown; label?: string }) {
  const href = str(to);
  if (!href.startsWith("/")) return null;
  return (
    <Button asChild size="sm" variant="outline" className="h-7 gap-1 text-xs">
      <Link to={href as never}>
        {label} <ExternalLink className="h-3 w-3" />
      </Link>
    </Button>
  );
}

function ConfirmationCard({
  part,
  toolName,
  onRespond,
}: {
  part: ToolPartView;
  toolName: string;
  onRespond: (approvalId: string, approved: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState<"approve" | "cancel" | null>(null);
  const label = TOOL_LABELS[toolName];
  const approvalId = part.approval?.id;

  async function respond(approved: boolean) {
    if (!approvalId || busy) return;
    setBusy(approved ? "approve" : "cancel");
    try {
      await onRespond(approvalId, approved);
    } catch {
      setBusy(null);
    }
  }

  return (
    <CardShell icon={label?.icon ?? CheckCircle2} title={label?.confirm || "Approve this action?"}>
      <Rows rows={confirmationRows(toolName, asObj(part.input))} />
      <div className="flex gap-2 pt-1">
        <Button size="sm" className="h-8" onClick={() => void respond(true)} disabled={!approvalId || busy !== null}>
          {busy === "approve" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
          Approve
        </Button>
        <Button size="sm" variant="outline" className="h-8" onClick={() => void respond(false)} disabled={busy !== null}>
          Cancel
        </Button>
      </div>
      <p className="text-[11px] text-muted-foreground">Nothing is saved until you approve.</p>
    </CardShell>
  );
}

function ResultCard({ toolName, output }: { toolName: string; output: Obj }) {
  if (output.ok === false) {
    return (
      <CardShell tone="danger" icon={AlertTriangle} title={str(output.error) || "That didn't work."}>
        {output.hint ? <p className="text-xs text-muted-foreground">{str(output.hint)}</p> : null}
        <OpenLink to={output.link} label="Go there" />
      </CardShell>
    );
  }
  if (toolName === "create_lead") {
    const lead = asObj(output.lead);
    return (
      <CardShell tone="success" icon={CheckCircle2} title={`Lead created: ${str(lead.company)}`}>
        <Rows rows={[["Contact", lead.contact], ["Email", lead.email], ["Owner", lead.owner], ["Status", lead.status]]} />
        <OpenLink to={lead.link} label="Open lead" />
      </CardShell>
    );
  }
  if (toolName === "create_task") {
    const task = asObj(output.task);
    return (
      <CardShell tone="success" icon={CheckCircle2} title={`Task created: ${str(task.title)}`}>
        <Rows
          rows={[
            ["Due", [task.dueDate, task.dueTime].filter(Boolean).join(" at ")],
            ["Priority", task.priority],
            ["Assigned to", task.owner],
            ["Linked to", task.linkedTo],
          ]}
        />
        <OpenLink to={task.link} label="Open task" />
      </CardShell>
    );
  }
  if (toolName === "schedule_meeting") {
    const meeting = asObj(output.meeting);
    return (
      <CardShell
        tone="success"
        icon={CalendarClock}
        title={meeting.alreadyCreated ? "This meeting was already booked" : `Booked: ${str(meeting.title)}`}
      >
        <Rows
          rows={[
            ["When", `${str(meeting.date)} at ${str(meeting.time)}`],
            ["Length", `${str(meeting.durationMinutes)} minutes`],
            ["Guest", meeting.guest],
          ]}
        />
        <div className="flex flex-wrap gap-2">
          {typeof meeting.joinUrl === "string" && meeting.joinUrl.startsWith("https://") ? (
            <Button asChild size="sm" variant="outline" className="h-7 gap-1 text-xs">
              <a href={meeting.joinUrl} target="_blank" rel="noopener noreferrer">
                Join link <ExternalLink className="h-3 w-3" />
              </a>
            </Button>
          ) : null}
          <OpenLink to="/calendar" label="Open calendar" />
        </div>
      </CardShell>
    );
  }
  if (toolName === "get_calendar") return <AgendaCard output={output} />;
  if (toolName === "search_crm") return <SearchResultsCard output={output} />;
  if (toolName === "list_records") return <RecordListCard output={output} />;
  if (toolName === "get_record") return <RecordCard output={output} />;
  if (toolName === "get_overview") {
    return (
      <Tiles
        title={`Overview · ${str(output.scope)}`}
        values={asObj(output.summary)}
        labels={OVERVIEW_LABELS}
        money={["pipelineValue"]}
      />
    );
  }
  if (toolName === "get_activity") {
    return (
      <Tiles
        title={`Activity · ${str(output.person)} · ${str(output.from)} → ${str(output.to)}`}
        values={{ ...asObj(output.totals), ...asObj(output.recordTotals) }}
        labels={ACTIVITY_LABELS}
      />
    );
  }
  if (toolName === "update_task") {
    const task = asObj(output.task);
    return (
      <CardShell tone="success" icon={CheckCircle2} title={`Task updated: ${str(task.title)}`}>
        <Rows
          rows={[
            ["Due", [task.dueDate, task.dueTime].filter(Boolean).join(" at ")],
            ["Priority", task.priority],
            ["Status", task.status],
            ["Assigned to", task.owner],
          ]}
        />
        <OpenLink to={task.link} label="Open task" />
      </CardShell>
    );
  }
  if (toolName === "update_lead") {
    const lead = asObj(output.lead);
    return (
      <CardShell tone="success" icon={CheckCircle2} title={`Lead updated: ${str(lead.company)}`}>
        <Rows rows={[["Contact", lead.contact], ["Email", lead.email], ["Phone", lead.phone], ["Owner", lead.owner], ["Status", lead.status]]} />
        <OpenLink to={lead.link} label="Open lead" />
      </CardShell>
    );
  }
  if (toolName === "search_tasks") {
    const tasks = Array.isArray(output.tasks) ? (output.tasks as Obj[]) : [];
    if (!tasks.length) return <p className="text-xs text-muted-foreground">No matching tasks found.</p>;
    return (
      <div className="space-y-1 rounded-lg border border-border bg-card p-2">
        {tasks.map((task) => (
          <Link
            key={str(task.taskId)}
            to={str(task.link) as never}
            className="flex items-center justify-between gap-2 rounded px-2 py-1 text-xs hover:bg-muted"
          >
            <span className="min-w-0 truncate">
              <span className="font-medium">{str(task.title)}</span>
              <span className="text-muted-foreground"> · {[task.dueDate, task.dueTime].filter(Boolean).join(" ")}</span>
            </span>
            <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" />
          </Link>
        ))}
      </div>
    );
  }
  if (toolName === "show_chart") {
    const chart = output.chart as ChartSpec | undefined;
    return chart ? <AssistantChart spec={chart} /> : null;
  }
  if (toolName === "show_me") {
    return <ShowMeCard output={output} />;
  }
  if (toolName === "get_help_article") {
    // Steps are in the assistant's reply; offer a "Take me there" button for the best article.
    const articles = Array.isArray(output.articles) ? (output.articles as Obj[]) : [];
    const showMe = articles.map((article) => asObj(article.showMe)).find((target) => str(target.route));
    return showMe ? <ShowMeCard output={showMe} /> : null;
  }
  if (toolName === "search_leads") {
    const leads = Array.isArray(output.leads) ? (output.leads as Obj[]) : [];
    if (!leads.length) {
      return <p className="text-xs text-muted-foreground">No matching leads found.</p>;
    }
    return (
      <div className="space-y-1 rounded-lg border border-border bg-card p-2">
        {leads.map((lead) => (
          <Link
            key={str(lead.leadId)}
            to={str(lead.link) as never}
            className="flex items-center justify-between gap-2 rounded px-2 py-1 text-xs hover:bg-muted"
          >
            <span className="min-w-0 truncate">
              <span className="font-medium">{str(lead.company)}</span>
              {lead.contact ? <span className="text-muted-foreground"> · {str(lead.contact)}</span> : null}
              {lead.archived ? <span className="text-muted-foreground"> · Archived</span> : null}
            </span>
            <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" />
          </Link>
        ))}
      </div>
    );
  }
  return null;
}

/** One tool step in a reply: progress, a confirmation card, or the result. */
export function ToolPartCard({
  part,
  onRespond,
}: {
  part: ToolPartView;
  onRespond: (approvalId: string, approved: boolean) => Promise<void>;
}) {
  const toolName = part.type.replace(/^tool-/, "");
  const label = TOOL_LABELS[toolName];

  switch (part.state) {
    case "approval-requested":
      return <ConfirmationCard part={part} toolName={toolName} onRespond={onRespond} />;
    case "approval-responded":
      return part.approval?.approved ? (
        <Working text={label?.working ?? "Working"} />
      ) : (
        <CardShell tone="muted" icon={Ban} title="Cancelled" />
      );
    case "output-denied":
      return <CardShell tone="muted" icon={Ban} title="Cancelled. Nothing was changed." />;
    case "output-error":
      return (
        <CardShell tone="danger" icon={AlertTriangle} title="That didn't work. Nothing was changed." />
      );
    case "output-available":
      return <ResultCard toolName={toolName} output={asObj(part.output)} />;
    default:
      return <Working text={label?.working ?? "Working"} />;
  }
}

function Working({ text }: { text: string }) {
  return (
    <div className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/50 px-3 py-1 text-xs text-muted-foreground">
      <Loader2 className="h-3 w-3 animate-spin" /> {text}…
    </div>
  );
}

function ShowMeCard({ output }: { output: Obj }) {
  const navigate = useNavigate();
  const route = str(output.route);
  const target = str(output.target);
  if (!route.startsWith("/") || !target) return null;
  return (
    <CardShell icon={MousePointerClick} title={`Show me: ${str(output.label)}`}>
      <Button
        size="sm"
        className="h-8 gap-1.5"
        onClick={() => {
          void navigate({ to: route as never }).then(() => highlightAssistantTarget(target));
        }}
      >
        <MousePointerClick className="h-3.5 w-3.5" /> Take me there
      </Button>
    </CardShell>
  );
}

// ---------------------------------------------------------------------------------------------
// Read-only result cards (calendar agenda, search, lists, one record, overview, activity).

const dayHeading = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

function AgendaCard({ output }: { output: Obj }) {
  const items = Array.isArray(output.items) ? (output.items as Obj[]) : [];
  const byDay = new Map<string, Obj[]>();
  for (const item of items) {
    const day = str(item.date);
    byDay.set(day, [...(byDay.get(day) ?? []), item]);
  }
  return (
    <div className="space-y-2 rounded-lg border border-border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium">
          <CalendarClock className="h-4 w-4 text-primary" /> {str(output.whose)}
        </div>
        <span className="text-xs text-muted-foreground">
          {str(output.from) === str(output.to) ? str(output.from) : `${str(output.from)} → ${str(output.to)}`}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="py-2 text-xs text-muted-foreground">Nothing scheduled.</p>
      ) : (
        [...byDay.entries()].map(([day, dayItems]) => (
          <div key={day} className="space-y-1">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {day ? dayHeading.format(new Date(`${day}T00:00:00Z`)) : "No date"}
            </div>
            {dayItems.map((item, index) => (
              <Link
                key={`${day}-${index}`}
                to={str(item.link) as never}
                className="flex items-start gap-3 rounded-md px-2 py-1.5 text-xs hover:bg-muted"
              >
                <span className="w-20 shrink-0 font-medium tabular-nums text-foreground">
                  {str(item.time) ? `${str(item.time)}${str(item.endTime) ? `–${str(item.endTime)}` : ""}` : "All day"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{str(item.title)}</span>
                  <span className="block truncate text-muted-foreground">
                    {[str(item.type), str(item.where), str(item.with), str(item.owner)].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {typeof item.joinUrl === "string" && item.joinUrl.startsWith("https://") ? (
                  <a
                    href={item.joinUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(event) => event.stopPropagation()}
                    className="shrink-0 font-medium text-primary underline underline-offset-2"
                  >
                    Join
                  </a>
                ) : null}
              </Link>
            ))}
          </div>
        ))
      )}
      {output.truncated ? <p className="text-[11px] text-muted-foreground">Showing the first 31 days.</p> : null}
    </div>
  );
}

const GROUP_LABELS: Record<string, string> = {
  leads: "Leads",
  deals: "Deals",
  organizations: "Organizations",
  contacts: "Contacts",
  quotes: "Quotes",
  invoices: "Invoices",
  deliveryNotes: "Delivery notes",
  tasks: "Tasks",
  demos: "Demos",
  products: "Products",
};

function RowLinks({ rows }: { rows: Obj[] }) {
  return (
    <>
      {rows.map((row, index) => (
        <Link
          key={`${str(row.id)}-${index}`}
          to={str(row.link) as never}
          className="flex items-center justify-between gap-2 rounded px-2 py-1 text-xs hover:bg-muted"
        >
          <span className="min-w-0">
            <span className="block truncate font-medium">{str(row.title)}</span>
            {str(row.detail) ? <span className="block truncate text-muted-foreground">{str(row.detail)}</span> : null}
          </span>
          <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" />
        </Link>
      ))}
    </>
  );
}

function SearchResultsCard({ output }: { output: Obj }) {
  const groups = Array.isArray(output.groups) ? (output.groups as Obj[]) : [];
  if (!groups.length) return <p className="text-xs text-muted-foreground">Nothing in the CRM matches that.</p>;
  return (
    <div className="space-y-2 rounded-lg border border-border bg-card p-2">
      {groups.map((group) => (
        <div key={str(group.group)}>
          <div className="px-2 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {GROUP_LABELS[str(group.group)] ?? str(group.group)}
          </div>
          <RowLinks rows={Array.isArray(group.results) ? (group.results as Obj[]) : []} />
        </div>
      ))}
    </div>
  );
}

function RecordListCard({ output }: { output: Obj }) {
  const rows = Array.isArray(output.rows) ? (output.rows as Obj[]) : [];
  const module = str(output.module);
  const total = Number(output.total ?? rows.length);
  return (
    <div className="space-y-1 rounded-lg border border-border bg-card p-2">
      <div className="flex items-center justify-between px-2 pt-1 text-xs">
        <span className="font-medium capitalize">{str(output.scope) || module}</span>
        <span className="text-muted-foreground">
          {rows.length < total ? `${rows.length} of ${total}` : `${total}`}
          {typeof output.totalValue === "number" ? ` · R ${Math.round(output.totalValue).toLocaleString("en-ZA")}` : ""}
        </span>
      </div>
      {rows.length ? <RowLinks rows={rows} /> : <p className="px-2 py-1 text-xs text-muted-foreground">Nothing found.</p>}
    </div>
  );
}

function RecordCard({ output }: { output: Obj }) {
  const record = asObj(output.record);
  const fields = Object.entries(asObj(record.fields));
  return (
    <CardShell icon={Search} title={str(record.title)}>
      <Rows rows={fields as Row[]} />
      <OpenLink to={record.link} label="Open" />
    </CardShell>
  );
}

const OVERVIEW_LABELS: Record<string, string> = {
  totalLeads: "Total leads",
  newLeadsToday: "New leads today",
  newLeads90d: "New leads (90 days)",
  qualifiedLeads: "Qualified leads",
  activeDeals: "Active deals",
  pipelineValue: "Pipeline value",
  wonDeals: "Won deals",
  lostDeals: "Lost deals",
  upcomingMeetings: "Upcoming meetings",
  overdueTasks: "Overdue tasks",
};

const ACTIVITY_LABELS: Record<string, string> = {
  callsMade: "Calls",
  demosBooked: "Demos booked",
  demosGiven: "Demos given",
  emailsSent: "Emails",
  bulkEmailsSent: "Bulk emails",
  whatsAppSent: "WhatsApp",
  bulkWhatsAppSent: "Bulk WhatsApp",
  quotesCreated: "Quotes created",
  quotesApproved: "Quotes approved",
  dealsCreated: "Deals created",
  meetingsBooked: "Meetings booked",
  meetingsCompleted: "Meetings held",
};

function Tiles({ title, values, labels, money }: { title: string; values: Obj; labels: Record<string, string>; money?: string[] }) {
  const entries = Object.entries(labels).filter(([key]) => values[key] !== undefined);
  return (
    <div className="space-y-2 rounded-lg border border-border bg-card p-3">
      <div className="text-sm font-medium">{title}</div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {entries.map(([key, label]) => (
          <div key={key} className="rounded-md bg-muted/50 px-2.5 py-2">
            <div className="text-[11px] text-muted-foreground">{label}</div>
            <div className="text-sm font-semibold tabular-nums">
              {money?.includes(key)
                ? `R ${Math.round(Number(values[key]) || 0).toLocaleString("en-ZA")}`
                : Number(values[key] ?? 0).toLocaleString("en-ZA")}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
