// Automations (Zernio): pure rules for the three templates users build in the CRM and how each turns
// into a Zernio object. Comment replies become Zernio comment automations; DM auto-replies and lead
// capture become Zernio workflows (a node/edge graph). No Convex imports, so tests can run them.

export const AUTOMATION_TEMPLATES = ["comment_reply", "dm_auto_reply", "lead_capture"] as const;
export type AutomationTemplate = (typeof AUTOMATION_TEMPLATES)[number];

/** Platforms each template can run on (Zernio's support). */
export const TEMPLATE_PLATFORMS: Record<AutomationTemplate, readonly string[]> = {
  comment_reply: ["instagram", "facebook", "tiktok", "threads", "linkedin", "youtube"],
  dm_auto_reply: ["whatsapp", "instagram", "facebook", "telegram"],
  lead_capture: ["whatsapp", "instagram", "facebook", "telegram"],
};

/** Comment automations can only DM the commenter on Instagram and Facebook. */
export function canDmCommenters(platform: string) {
  return platform === "instagram" || platform === "facebook";
}

export type AutomationConfig = {
  // comment_reply
  keywords?: string[];
  matchMode?: "contains" | "word" | "exact";
  zernioPostId?: string;
  postLabel?: string;
  dmMessage?: string;
  buttonTitle?: string;
  buttonUrl?: string;
  commentReply?: string;
  // dm_auto_reply + lead_capture trigger
  triggerKeywords?: string[];
  triggerMatch?: "any" | "contains" | "exact";
  onlyFirstMessage?: boolean;
  cooldownHours?: number;
  // dm_auto_reply
  replyText?: string;
  handoff?: boolean;
  // lead_capture
  questions?: Array<{ question: string }>;
  thankYou?: string;
};

export const MAX_QUESTIONS = 5;
export const MAX_KEYWORDS = 20;

function clean(list: string[] | undefined) {
  return Array.from(new Set((list ?? []).map((item) => item.trim()).filter(Boolean))).slice(0, MAX_KEYWORDS);
}

/** Everything wrong with an automation before it goes to Zernio, in plain words. */
export function validateAutomation(input: {
  name: string;
  template: AutomationTemplate;
  platform: string;
  config: AutomationConfig;
}): string[] {
  const problems: string[] = [];
  const c = input.config;
  if (!input.name.trim()) problems.push("Give the automation a name.");
  if (!TEMPLATE_PLATFORMS[input.template].includes(input.platform)) problems.push("That account can't run this kind of automation.");
  if (input.template === "comment_reply") {
    const dm = canDmCommenters(input.platform);
    if (dm && !c.dmMessage?.trim() && !c.commentReply?.trim()) problems.push("Write the private message, a public reply, or both.");
    if (!dm && !c.commentReply?.trim()) problems.push("Write the public reply.");
    if ((c.buttonTitle?.trim() || c.buttonUrl?.trim()) && !(c.buttonTitle?.trim() && /^https?:\/\//i.test(c.buttonUrl?.trim() ?? ""))) {
      problems.push("A button needs a label and a link starting with https://.");
    }
    if ((c.buttonTitle?.length ?? 0) > 20) problems.push("Button labels can be at most 20 characters.");
    if ((c.dmMessage?.length ?? 0) > 1000) problems.push("The private message can be at most 1,000 characters.");
    if ((c.commentReply?.length ?? 0) > 2200) problems.push("The public reply can be at most 2,200 characters.");
  } else {
    if (c.triggerMatch && c.triggerMatch !== "any" && clean(c.triggerKeywords).length === 0) {
      problems.push("Add at least one keyword, or choose to answer every message.");
    }
    const cooldown = c.cooldownHours ?? 24;
    if (!Number.isInteger(cooldown) || cooldown < 1 || cooldown > 720) problems.push("Wait between 1 and 720 hours before answering the same person again.");
  }
  if (input.template === "dm_auto_reply" && !c.replyText?.trim()) problems.push("Write the automatic reply.");
  if (input.template === "lead_capture") {
    const questions = (c.questions ?? []).filter((q) => q.question.trim());
    if (questions.length === 0) problems.push("Add at least one question.");
    if (questions.length > MAX_QUESTIONS) problems.push(`Ask at most ${MAX_QUESTIONS} questions.`);
    if (!c.thankYou?.trim()) problems.push("Write the thank-you message sent at the end.");
  }
  return problems;
}

type Node = { id: string; type: string; config?: Record<string, unknown>; position: { x: number; y: number } };
type Edge = { id: string; source: string; target: string; sourceHandle?: string | null };

function triggerNode(c: AutomationConfig): Node {
  const keywords = clean(c.triggerKeywords);
  const matchType = keywords.length === 0 ? "any" : (c.triggerMatch ?? "contains");
  return {
    id: "trigger",
    type: "trigger",
    position: { x: 0, y: 0 },
    config: {
      triggerType: "inbound_message",
      keywords: matchType === "any" ? [] : keywords,
      matchType,
      onlyFirstMessage: Boolean(c.onlyFirstMessage),
      cooldownHours: c.cooldownHours ?? 24,
    },
  };
}

function text(id: string, value: string, y: number): Node {
  return { id, type: "send_message", position: { x: 0, y }, config: { messageType: "text", text: value.trim() } };
}

/** Keys the lead-capture webhook body carries, in order (the CRM parses them back in this order). */
export function captureKeys(questionCount: number) {
  return ["name", "phone", "handle", "conversationId", ...Array.from({ length: questionCount }, (_, i) => `answer${i + 1}`), "end"];
}

/** Body Zernio sends to the CRM when a lead finishes the questions ({{…}} filled in by Zernio). */
export function captureBodyTemplate(questionCount: number) {
  const values: Record<string, string> = {
    name: "{{contact.name}}",
    phone: "{{contact.phone}}",
    handle: "{{contact.handle}}",
    conversationId: "{{conversationId}}",
    end: "1",
  };
  return `{${captureKeys(questionCount)
    .map((key) => `"${key}":"${values[key] ?? `{{${key}}}`}"`)
    .join(",")}}`;
}

/** The Zernio workflow graph for a DM auto-reply or lead-capture automation. */
export function buildWorkflowGraph(
  template: "dm_auto_reply" | "lead_capture",
  c: AutomationConfig,
  capture?: { url: string; secret: string },
): { nodes: Node[]; edges: Edge[]; entryNodeId: string } {
  const nodes: Node[] = [triggerNode(c)];
  const edges: Edge[] = [];
  const link = (source: string, target: string, sourceHandle?: string) =>
    edges.push({ id: `${source}-${sourceHandle ?? "out"}-${target}`, source, target, ...(sourceHandle ? { sourceHandle } : {}) });

  if (template === "dm_auto_reply") {
    nodes.push(text("reply", c.replyText ?? "", 120));
    link("trigger", "reply");
    if (c.handoff) {
      nodes.push({ id: "handoff", type: "handoff", position: { x: 0, y: 240 }, config: { note: "Auto-reply sent. Please follow up." } });
      link("reply", "handoff");
    } else {
      nodes.push({ id: "end", type: "end", position: { x: 0, y: 240 } });
      link("reply", "end");
    }
    return { nodes, edges, entryNodeId: "trigger" };
  }

  if (!capture) throw new Error("Lead capture needs the CRM webhook address.");
  const questions = (c.questions ?? []).map((q) => q.question.trim()).filter(Boolean).slice(0, MAX_QUESTIONS);
  let previous = "trigger";
  let previousHandle: string | undefined;
  let y = 120;
  questions.forEach((question, index) => {
    const ask = `ask${index + 1}`;
    const wait = `wait${index + 1}`;
    nodes.push(text(ask, question, y));
    nodes.push({ id: wait, type: "wait_for_reply", position: { x: 0, y: y + 60 }, config: { timeoutMinutes: 1440, saveAs: `answer${index + 1}` } });
    link(previous, ask, previousHandle);
    link(ask, wait);
    link(wait, "timeout_end", "timeout");
    previous = wait;
    previousHandle = "reply";
    y += 140;
  });
  nodes.push({
    id: "crm",
    type: "webhook",
    position: { x: 0, y },
    config: {
      url: capture.url,
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CRM-Token": capture.secret },
      bodyTemplate: captureBodyTemplate(questions.length),
      saveAs: "crm",
    },
  });
  link(previous, "crm", previousHandle);
  nodes.push(text("thanks", c.thankYou ?? "Thank you!", y + 120));
  link("crm", "thanks", "success");
  link("crm", "thanks", "error");
  nodes.push({ id: "end", type: "end", position: { x: 0, y: y + 240 } });
  link("thanks", "end");
  nodes.push({ id: "timeout_end", type: "end", position: { x: 300, y: 300 } });
  return { nodes, edges, entryNodeId: "trigger" };
}

/** The body for Zernio's comment automation (POST/PATCH /v1/comment-automations). */
export function buildCommentAutomation(input: {
  name: string;
  platform: string;
  zernioAccountId: string;
  profileId: string;
  config: AutomationConfig;
  isActive: boolean;
}) {
  const c = input.config;
  const keywords = clean(c.keywords);
  const dm = canDmCommenters(input.platform) ? c.dmMessage?.trim() : undefined;
  const button =
    dm && c.buttonTitle?.trim() && c.buttonUrl?.trim() ? [{ type: "url", title: c.buttonTitle.trim(), url: c.buttonUrl.trim() }] : undefined;
  return {
    profileId: input.profileId,
    accountId: input.zernioAccountId,
    name: input.name.trim(),
    trigger: "comment",
    ...(c.zernioPostId ? { postId: c.zernioPostId } : {}),
    ...(keywords.length ? { keywords, matchMode: c.matchMode ?? "contains" } : { keywords: [] }),
    ...(dm ? { dmMessage: dm } : {}),
    ...(button ? { buttons: button } : {}),
    ...(c.commentReply?.trim() ? { commentReply: c.commentReply.trim() } : {}),
    repeatPolicy: { mode: "once" },
    isActive: input.isActive,
  };
}

/**
 * Reads the lead-capture body. Zernio fills replies into a JSON template as-is, so a reply with a
 * quote mark can break the JSON; then the values are cut out between the known keys instead.
 */
export function parseCaptureBody(body: string, keys: string[]): Record<string, string> {
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    if (parsed && typeof parsed === "object") {
      return Object.fromEntries(keys.map((key) => [key, typeof parsed[key] === "string" ? (parsed[key] as string).trim() : ""]));
    }
  } catch {
    // fall through to the tolerant reader
  }
  const result: Record<string, string> = {};
  for (let i = 0; i < keys.length; i++) {
    const marker = `"${keys[i]}":"`;
    const start = body.indexOf(marker);
    if (start < 0) {
      result[keys[i]] = "";
      continue;
    }
    const from = start + marker.length;
    const nextMarker = i + 1 < keys.length ? `","${keys[i + 1]}":"` : `"}`;
    const end = body.indexOf(nextMarker, from);
    result[keys[i]] = (end < 0 ? body.slice(from) : body.slice(from, end)).trim();
  }
  return result;
}

export const AUTOMATION_TEMPLATE_INFO: Record<AutomationTemplate, { title: string; description: string }> = {
  comment_reply: {
    title: "Reply to comments",
    description: "When someone comments (optionally with a keyword) on your posts, send them a private message and/or reply publicly.",
  },
  dm_auto_reply: {
    title: "Auto-reply to messages",
    description: "Answer incoming WhatsApp, Instagram, Facebook or Telegram messages straight away: every message or only ones with keywords.",
  },
  lead_capture: {
    title: "Capture a lead",
    description: "Ask a few questions in the chat and create the person as a lead in the CRM with their answers.",
  },
};
