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
