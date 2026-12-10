// Chat cards for the assistant's Lead Hunter, Conversations, Social Media, Automations and Team Messages tools:
// progress labels, the rows on approval cards, and result cards. Paid searches show their cost cap.
import { Link } from "@tanstack/react-router";
import {
  AudioLines,
  CheckCircle2,
  Coins,
  ExternalLink,
  Megaphone,
  MessagesSquare,
  Search,
  Send,
  UserPlus,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { estimateCostUsd } from "../../../../convex/leadHunter.lib";
import { estimateMapsCostUsd, mapsChargeCapUsd } from "../../../../convex/leadHunterMaps.lib";
import { CardShell, OpenLink, Rows, asObj, str, type Obj, type Row } from "./card-parts";

export const MODULE_TOOL_LABELS: Record<
  string,
  { working: string; confirm: string; icon: LucideIcon }
> = {
  lead_hunter_searches: { working: "Checking Lead Hunter", confirm: "", icon: Search },
  lead_hunter_count: { working: "Counting matches (free)", confirm: "", icon: Search },
  lead_hunter_search: {
    working: "Starting the search",
    confirm: "Run this paid Lead Hunter search?",
    icon: Coins,
  },
  lead_hunter_import: {
    working: "Adding to Leads",
    confirm: "Add these results to Leads?",
    icon: UserPlus,
  },
  search_conversations: { working: "Looking up conversations", confirm: "", icon: AudioLines },
  get_conversation: { working: "Opening the conversation", confirm: "", icon: AudioLines },
  update_conversation: {
    working: "Updating the conversation",
    confirm: "Change this conversation?",
    icon: AudioLines,
  },
  list_social: { working: "Checking Social Media", confirm: "", icon: Megaphone },
  get_social_post: { working: "Opening the post", confirm: "", icon: Megaphone },
  save_social_post: {
    working: "Saving the draft",
    confirm: "Save this post as a draft?",
    icon: Megaphone,
  },
  publish_social_post: {
    working: "Sending to the social networks",
    confirm: "Publish this post?",
    icon: Send,
  },
  list_automations: { working: "Checking automations", confirm: "", icon: Workflow },
  get_automation: { working: "Opening the automation", confirm: "", icon: Workflow },
  list_chat_channels: { working: "Checking Team Messages", confirm: "", icon: MessagesSquare },
  read_chat: { working: "Reading messages", confirm: "", icon: MessagesSquare },
  send_chat_message: {
    working: "Posting the message",
    confirm: "Post this message as you?",
    icon: MessagesSquare,
  },
  save_automation: {
    working: "Saving the automation",
    confirm: "Save this automation (switched off)?",
    icon: Workflow,
  },
  change_automation_status: {
    working: "Updating the automation",
    confirm: "Change this automation?",
    icon: Workflow,
  },
};

const TEMPLATE_TITLES: Record<string, string> = {
  comment_reply: "Reply to comments",
  dm_auto_reply: "Auto-reply to messages",
  lead_capture: "Capture a lead",
  custom_workflow: "Build your own steps",
};

const STATUS_ACTIONS: Record<string, string> = {
  send_for_approval: "Send for approval",
  switch_on: "Switch on (goes live)",
  send_back: "Send back to draft",
  pause: "Pause",
};

const PUBLISH_ACTIONS: Record<string, string> = {
  publish_now: "Publish now (public)",
  schedule: "Schedule",
  cancel: "Cancel the scheduled post",
  retry: "Retry the failed platforms",
};

function usd(value: number) {
  return `$${value.toFixed(value < 1 ? 3 : 2)}`;
}

function list(value: unknown) {
  return Array.isArray(value) ? value.map(str).filter(Boolean).join(", ") : str(value);
}

/** The most a search on the approval card can cost (the same estimate the server caps it at). */
function searchCost(input: Obj) {
  if (input.tool === "maps") {
    const maps = asObj(input.maps);
    const terms = Array.isArray(maps.searchTerms) ? maps.searchTerms.map(str) : [];
    if (!terms.length) return "";
    const estimate = estimateMapsCostUsd({
      searchTerms: terms,
      location: str(maps.location),
      maxPlacesPerTerm: Number(maps.maxPlacesPerTerm) || 20,
      minStars: str(maps.minStars) || undefined,
      website: str(maps.website) || undefined,
      skipClosed: maps.skipClosed === true,
      scrapeContacts: maps.scrapeContacts === true,
    });
    return `Up to ${usd(mapsChargeCapUsd(estimate))} of Apify credit`;
  }
  const filters = asObj(input.filters);
  return `Up to ${usd(estimateCostUsd(Number(filters.maxResults) || 25, str(filters.emailMode) || "verified"))} of Apify credit`;
}

export function moduleConfirmationRows(toolName: string, input: Obj): Row[] | null {
  switch (toolName) {
    case "lead_hunter_search": {
      if (input.tool === "maps") {
        const maps = asObj(input.maps);
        return [
          ["Tool", "Google Maps Scraper"],
          ["Search for", list(maps.searchTerms)],
          ["Area", maps.location],
          ["Places per term", maps.maxPlacesPerTerm || 20],
          ["Emails & socials", maps.scrapeContacts ? "Yes" : ""],
          ["Cost", searchCost(input)],
        ];
      }
      const filters = asObj(input.filters);
      return [
        ["Tool", "B2B Lead Finder"],
        ["Job titles", list(filters.jobTitles)],
        ["Seniority", list(filters.seniorities)],
        ["Departments", list(filters.departments)],
        ["People in", list(filters.personLocations)],
        ["Companies in", list(filters.companyLocations)],
        ["Industries", list(filters.industries)],
        ["Company size", list(filters.companySizes)],
        ["Keywords", list(filters.companyKeywords)],
        ["Max results", filters.maxResults || 25],
        ["Emails", filters.emailMode === "none" ? "No emails" : "Verified emails only"],
        ["Cost", searchCost(input)],
      ];
    }
    case "lead_hunter_import": {
      const ids = Array.isArray(input.resultIds) ? input.resultIds.length : 0;
      return [
        ["Results", ids ? `${ids} selected` : "Up to 100 not yet added"],
        ["Owner", "You"],
        ["Duplicates", "Linked to the existing lead, not added twice"],
      ];
    }
    case "update_conversation":
      return [
        [
          "Change",
          input.action === "summarise_again"
            ? "Redo the AI summary and playbook score"
            : input.action === "unlink"
              ? "Unlink from its lead or contact"
              : "Link to a lead or contact (logs the summary there)",
        ],
      ];
    case "save_social_post":
      return [
        ["Text", str(input.text).slice(0, 400)],
        ["Accounts", `${Array.isArray(input.accountIds) ? input.accountIds.length : 0} chosen`],
        ["Saved as", "Draft (not published)"],
      ];
    case "publish_social_post":
      return [
        ["Action", PUBLISH_ACTIONS[str(input.action)] ?? input.action],
        [
          "When",
          input.action === "schedule" ? [input.date, input.time].filter(Boolean).join(" at ") : "",
        ],
      ];
    case "save_automation": {
      const config = asObj(input.config);
      return [
        ["Name", input.name],
        ["Template", TEMPLATE_TITLES[str(input.template)] ?? input.template],
        ["Keywords", list(config.keywords) || list(config.triggerKeywords)],
        ["Reply", config.replyText || config.commentReply || config.dmMessage],
        [
          "Questions",
          Array.isArray(config.questions)
            ? config.questions.map((q) => str(asObj(q).question)).join(" / ")
            : "",
        ],
        ["Steps", Array.isArray(config.steps) ? `${config.steps.length} steps` : ""],
        ["Status after", "Draft, switched off until approved"],
      ];
    }
    case "change_automation_status":
      return [
        ["Action", STATUS_ACTIONS[str(input.action)] ?? input.action],
        ["Note", input.note],
      ];
    case "send_chat_message":
      return [
        [
          "To",
          input.threadMessageId
            ? "Thread reply"
            : input.person
              ? `Direct message to ${str(input.person)}`
              : `#${str(input.channel).replace(/^#/, "")}`,
        ],
        ["Message", str(input.text).slice(0, 600)],
      ];
    default:
      return null;
  }
}

/** Extra line under the approval buttons for tools with effects outside the CRM. */
export function moduleConfirmationNote(toolName: string) {
  if (toolName === "lead_hunter_search")
    return "This spends Apify credit. Apify stops the run at the cost shown.";
  if (toolName === "publish_social_post")
    return "Published posts are public on the chosen networks.";
  return null;
}

function LinkRows({
  rows,
}: {
  rows: Array<{ key: string; to: string; title: string; detail: string }>;
}) {
  return (
    <div className="space-y-1 rounded-lg border border-border bg-card p-2">
      {rows.map((row) => (
        <Link
          key={row.key}
          to={row.to as never}
          className="flex items-center justify-between gap-2 rounded px-2 py-1 text-xs hover:bg-muted"
        >
          <span className="min-w-0 truncate">
            <span className="font-medium">{row.title}</span>
            {row.detail ? <span className="text-muted-foreground"> · {row.detail}</span> : null}
          </span>
          <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" />
        </Link>
      ))}
    </div>
  );
}

function asList(value: unknown) {
  return Array.isArray(value) ? (value as unknown[]).map(asObj) : [];
}

export function ModuleResultCard({ toolName, output }: { toolName: string; output: Obj }) {
  switch (toolName) {
    case "lead_hunter_searches": {
      if (output.search) {
        const search = asObj(output.search);
        return (
          <CardShell icon={Search} title={`${str(search.tool)} · ${str(search.status)}`}>
            <Rows
              rows={[
                ["Results", search.results],
                ["Already added", output.alreadyAdded],
                ["Not yet added", output.notYetAdded],
                ["Filters", list(search.filters)],
              ]}
            />
            <OpenLink to={search.link} label="Open Lead Hunter" />
          </CardShell>
        );
      }
      const searches = asList(output.searches);
      if (!searches.length)
        return <p className="text-xs text-muted-foreground">No Lead Hunter searches yet.</p>;
      return (
        <LinkRows
          rows={searches.map((search) => ({
            key: str(search.searchId),
            to: str(search.link),
            title: `${str(search.tool)}: ${list(search.filters).slice(0, 60)}`,
            detail: `${str(search.status)} · ${str(search.results)} results · ${str(search.startedAt).slice(0, 10)}`,
          }))}
        />
      );
    }
    case "lead_hunter_count":
      return (
        <CardShell icon={Search} title={`${Number(output.total).toLocaleString()} people match`}>
          <Rows
            rows={[
              [
                "To get",
                `${str(output.forResults)} results: about ${usd(Number(output.costIfSearchedUsd) || 0)}`,
              ],
            ]}
          />
        </CardShell>
      );
    case "lead_hunter_search": {
      const search = asObj(output.search);
      const cap = Number(search.chargeCapUsd ?? search.estimatedCostUsd) || 0;
      return (
        <CardShell tone="success" icon={CheckCircle2} title={`${str(search.tool)} search started`}>
          <Rows
            rows={[
              ["Cost cap", usd(cap)],
              ["Results", "Arrive in a few minutes"],
            ]}
          />
          <OpenLink to={search.link} label="Open Lead Hunter" />
        </CardShell>
      );
    }
    case "lead_hunter_import": {
      const result = asObj(output.import);
      return (
        <CardShell
          tone="success"
          icon={CheckCircle2}
          title={`Added ${str(result.imported)} to Leads`}
        >
          <Rows
            rows={[
              ["Already in the CRM", result.skippedDuplicates],
              ["Added before", result.alreadyImported],
            ]}
          />
          <OpenLink to={result.link} label="Open Leads" />
        </CardShell>
      );
    }
    case "search_conversations": {
      const rows = asList(output.conversations);
      if (!rows.length)
        return <p className="text-xs text-muted-foreground">No matching conversations found.</p>;
      return (
        <LinkRows
          rows={rows.map((row) => ({
            key: str(row.conversationId),
            to: str(row.link),
            title: str(row.title),
            detail: [
              str(row.date).slice(0, 10),
              row.linkedTo ? str(row.linkedTo) : "",
              row.playbookScore !== null && row.playbookScore !== undefined
                ? `${str(row.playbookScore)}%`
                : "",
            ]
              .filter(Boolean)
              .join(" · "),
          }))}
        />
      );
    }
    case "get_conversation": {
      const conversation = asObj(output.conversation);
      const scorecard = asObj(conversation.scorecard);
      return (
        <CardShell icon={AudioLines} title={str(conversation.title)}>
          <Rows
            rows={[
              ["When", str(conversation.date).slice(0, 10)],
              ["Length", conversation.duration],
              ["Linked to", conversation.linkedTo],
              ["Sentiment", conversation.sentiment],
              [
                "Playbook",
                scorecard.totalScore !== undefined
                  ? `${str(scorecard.totalScore)}% (${str(scorecard.playbook)})`
                  : "",
              ],
            ]}
          />
          <OpenLink to={conversation.link} label="Open conversation" />
        </CardShell>
      );
    }
    case "update_conversation": {
      const conversation = asObj(output.conversation);
      return (
        <CardShell
          tone="success"
          icon={CheckCircle2}
          title={
            output.action === "summarise_again"
              ? "New summary on its way"
              : `Updated: ${str(conversation.title)}`
          }
        >
          <Rows rows={[["Linked to", conversation.linkedTo || "Nothing"]]} />
          <OpenLink to={conversation.link} label="Open conversation" />
        </CardShell>
      );
    }
    case "list_social": {
      const posts = asList(output.posts);
      const accounts = asList(output.accounts);
      return (
        <div className="space-y-2">
          {accounts.length ? (
            <p className="text-xs text-muted-foreground">
              Connected:{" "}
              {accounts
                .map((account) => `${str(account.name)} (${str(account.platformLabel)})`)
                .join(", ")}
            </p>
          ) : null}
          {posts.length ? (
            <LinkRows
              rows={posts.map((post) => ({
                key: str(post.postId),
                to: str(post.link),
                title: str(post.text).slice(0, 60) || "Media post",
                detail: `${str(post.status)} · ${list(post.channels)}`,
              }))}
            />
          ) : (
            <p className="text-xs text-muted-foreground">No posts yet.</p>
          )}
        </div>
      );
    }
    case "get_social_post": {
      const post = asObj(output.post);
      const performance = asList(post.performance);
      return (
        <CardShell icon={Megaphone} title={`Post · ${str(post.status)}`}>
          <Rows
            rows={[
              ["Channels", list(post.channels)],
              ["Scheduled", str(post.scheduledFor).slice(0, 16).replace("T", " ")],
              ...performance.slice(0, 6).map((metric): Row => [str(metric.label), metric.value]),
              ["Problem", post.error],
            ]}
          />
          <OpenLink to={post.link} label="Open post" />
        </CardShell>
      );
    }
    case "save_social_post": {
      const post = asObj(output.post);
      const needed = Array.isArray(output.stillNeeded) ? output.stillNeeded.map(str) : [];
      return (
        <CardShell tone="success" icon={CheckCircle2} title="Draft saved">
          <Rows
            rows={[
              ["Channels", list(post.channels)],
              ["Before publishing", needed.join(" ")],
            ]}
          />
          <OpenLink to={post.link} label="Open draft" />
        </CardShell>
      );
    }
    case "publish_social_post": {
      const post = asObj(output.post);
      return (
        <CardShell tone="success" icon={CheckCircle2} title={`Post ${str(post.status)}`}>
          <Rows
            rows={[
              ["Channels", list(post.channels)],
              ["Scheduled", str(post.scheduledFor).slice(0, 16).replace("T", " ")],
            ]}
          />
          <OpenLink to={post.link} label="Open in Social Media" />
        </CardShell>
      );
    }
    case "list_automations": {
      const rows = asList(output.automations);
      if (!rows.length) return <p className="text-xs text-muted-foreground">No automations yet.</p>;
      return (
        <LinkRows
          rows={rows.map((row) => ({
            key: str(row.automationId),
            to: str(row.link),
            title: str(row.name),
            detail: `${str(row.templateTitle)} · ${str(row.status).replace("_", " ")}`,
          }))}
        />
      );
    }
    case "list_chat_channels": {
      const channels = asList(output.channels);
      const dms = asList(output.directMessages);
      const rows = [
        ...channels.map((row) => ({
          key: str(row.channelId),
          to: str(row.link),
          title: str(row.name),
          detail: [row.unread ? `${str(row.unread)} unread` : "", row.mentions ? `${str(row.mentions)} mentions` : ""].filter(Boolean).join(" · "),
        })),
        ...dms.map((row) => ({
          key: str(row.channelId),
          to: str(row.link),
          title: str(row.with),
          detail: row.unread ? `${str(row.unread)} unread` : "",
        })),
      ];
      if (!rows.length) return <p className="text-xs text-muted-foreground">No channels yet.</p>;
      return <LinkRows rows={rows} />;
    }
    case "read_chat": {
      const messages = asList(output.messages);
      return (
        <CardShell icon={MessagesSquare} title={str(output.where) || "Messages"}>
          <Rows rows={[["Messages read", String(messages.length)]]} />
          {output.link ? <OpenLink to={output.link} label="Open in Messages" /> : null}
        </CardShell>
      );
    }
    case "send_chat_message":
      return (
        <CardShell tone="success" icon={CheckCircle2} title={`Posted in ${str(output.where)}`}>
          <Rows rows={[["Message", str(output.text).slice(0, 300)]]} />
          <OpenLink to={output.link} label="Open in Messages" />
        </CardShell>
      );
    case "get_automation":
    case "save_automation":
    case "change_automation_status": {
      const automation = asObj(output.automation);
      const done = toolName !== "get_automation";
      return (
        <CardShell
          tone={done ? "success" : "default"}
          icon={done ? CheckCircle2 : Workflow}
          title={str(automation.name)}
        >
          <Rows
            rows={[
              ["Template", automation.templateTitle],
              ["Account", automation.account],
              ["Status", str(automation.status).replace("_", " ")],
              ["Leads captured", automation.leadsCaptured],
              ["Review note", automation.reviewNote],
            ]}
          />
          <OpenLink to={automation.link} label="Open Automations" />
        </CardShell>
      );
    }
    default:
      return null;
  }
}
