// Automations (Zernio): pure rules for the three templates users build in the CRM and how each turns
// into a Zernio object. Comment replies become Zernio comment automations; DM auto-replies and lead
// capture become Zernio workflows (a node/edge graph). No Convex imports, so tests can run them.

export const AUTOMATION_TEMPLATES = [
  "comment_reply",
  "dm_auto_reply",
  "lead_capture",
  "custom_workflow",
] as const;
export type AutomationTemplate = (typeof AUTOMATION_TEMPLATES)[number];

/** Platforms each template can run on (Zernio's support). */
export const TEMPLATE_PLATFORMS: Record<AutomationTemplate, readonly string[]> = {
  comment_reply: ["instagram", "facebook", "tiktok", "threads", "linkedin", "youtube"],
  dm_auto_reply: ["whatsapp", "instagram", "facebook", "telegram"],
  lead_capture: ["whatsapp", "instagram", "facebook", "telegram"],
  custom_workflow: ["whatsapp", "instagram", "facebook", "telegram"],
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
  // custom_workflow
  steps?: WorkflowStep[];
};

export const MAX_QUESTIONS = 5;
export const MAX_KEYWORDS = 20;

function clean(list: string[] | undefined) {
  return Array.from(new Set((list ?? []).map((item) => item.trim()).filter(Boolean))).slice(
    0,
    MAX_KEYWORDS,
  );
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
  if (!TEMPLATE_PLATFORMS[input.template].includes(input.platform))
    problems.push("That account can't run this kind of automation.");
  if (input.template === "comment_reply") {
    const dm = canDmCommenters(input.platform);
    if (dm && !c.dmMessage?.trim() && !c.commentReply?.trim())
      problems.push("Write the private message, a public reply, or both.");
    if (!dm && !c.commentReply?.trim()) problems.push("Write the public reply.");
    if (
      (c.buttonTitle?.trim() || c.buttonUrl?.trim()) &&
      !(c.buttonTitle?.trim() && /^https?:\/\//i.test(c.buttonUrl?.trim() ?? ""))
    ) {
      problems.push("A button needs a label and a link starting with https://.");
    }
    if ((c.buttonTitle?.length ?? 0) > 20)
      problems.push("Button labels can be at most 20 characters.");
    if ((c.dmMessage?.length ?? 0) > 1000)
      problems.push("The private message can be at most 1,000 characters.");
    if ((c.commentReply?.length ?? 0) > 2200)
      problems.push("The public reply can be at most 2,200 characters.");
  } else {
    if (c.triggerMatch && c.triggerMatch !== "any" && clean(c.triggerKeywords).length === 0) {
      problems.push("Add at least one keyword, or choose to answer every message.");
    }
    const cooldown = c.cooldownHours ?? 24;
    if (!Number.isInteger(cooldown) || cooldown < 1 || cooldown > 720)
      problems.push("Wait between 1 and 720 hours before answering the same person again.");
  }
  if (input.template === "dm_auto_reply" && !c.replyText?.trim())
    problems.push("Write the automatic reply.");
  if (input.template === "custom_workflow")
    problems.push(...validateSteps(c.steps ?? [], input.platform));
  if (input.template === "lead_capture") {
    const questions = (c.questions ?? []).filter((q) => q.question.trim());
    if (questions.length === 0) problems.push("Add at least one question.");
    if (questions.length > MAX_QUESTIONS) problems.push(`Ask at most ${MAX_QUESTIONS} questions.`);
    if (!c.thankYou?.trim()) problems.push("Write the thank-you message sent at the end.");
  }
  return problems;
}

type Node = {
  id: string;
  type: string;
  config?: Record<string, unknown>;
  position: { x: number; y: number };
};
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
  return {
    id,
    type: "send_message",
    position: { x: 0, y },
    config: { messageType: "text", text: value.trim() },
  };
}

/** Keys the lead-capture webhook body carries, in order (the CRM parses them back in this order). */
export function captureKeys(questionCount: number) {
  return captureKeysFor(Array.from({ length: questionCount }, (_, i) => `answer${i + 1}`));
}

/** The webhook body keys around a list of saved answers (variables). */
export function captureKeysFor(variables: string[]) {
  return ["name", "phone", "handle", "conversationId", ...variables, "end"];
}

/** Body Zernio sends to the CRM when a lead finishes the questions ({{…}} filled in by Zernio). */
export function captureBodyTemplate(questionCount: number) {
  return captureBodyTemplateFor(captureKeys(questionCount));
}

function captureBodyTemplateFor(keys: string[]) {
  const values: Record<string, string> = {
    name: "{{contact.name}}",
    phone: "{{contact.phone}}",
    handle: "{{contact.handle}}",
    conversationId: "{{conversationId}}",
    end: "1",
  };
  return `{${keys.map((key) => `"${key}":"${values[key] ?? `{{${key}}}`}"`).join(",")}}`;
}

/** The answers a lead-creating automation sends to the CRM: webhook key plus the label shown in the lead's notes. */
export function captureFields(
  template: AutomationTemplate,
  config: AutomationConfig,
): Array<{ key: string; label: string }> {
  if (template === "lead_capture") {
    return (config.questions ?? [])
      .map((q) => q.question.trim())
      .filter(Boolean)
      .slice(0, MAX_QUESTIONS)
      .map((question, i) => ({ key: `answer${i + 1}`, label: question }));
  }
  if (template === "custom_workflow")
    return workflowVariables(config.steps ?? []).map((v) => ({ key: v.name, label: v.label }));
  return [];
}

function captureWebhookNode(
  id: string,
  capture: { url: string; secret: string },
  keys: string[],
  y: number,
): Node {
  return {
    id,
    type: "webhook",
    position: { x: 0, y },
    config: {
      url: capture.url,
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CRM-Token": capture.secret },
      bodyTemplate: captureBodyTemplateFor(keys),
      saveAs: "crm",
    },
  };
}

// ---------------------------------------------------------------------------------------------------
// Advanced steps editor (custom_workflow): a flat list of steps. Each step continues to the next one
// unless it names another step ("jump") or the finish. It becomes a Zernio v1 workflow graph.

export const STEP_TYPES = [
  "message",
  "ask",
  "condition",
  "delay",
  "add_tag",
  "remove_tag",
  "set_field",
  "split",
  "save_lead",
  "handoff",
  "end",
] as const;
export type StepType = (typeof STEP_TYPES)[number];

export const CONDITION_OPERATORS = [
  "equals",
  "not_equals",
  "contains",
  "not_contains",
  "starts_with",
  "exists",
  "not_exists",
  "greater_than",
  "less_than",
  "has_tag",
  "not_has_tag",
] as const;
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];

export type StepRule = {
  id: string;
  variable: string;
  operator: ConditionOperator;
  value?: string;
  next?: string;
};

export type WorkflowStep = {
  id: string;
  type: StepType;
  text?: string;
  quickReplies?: string[];
  buttons?: Array<{ title: string; url: string }>;
  saveAs?: string;
  timeoutMinutes?: number;
  rules?: StepRule[];
  delayMinutes?: number;
  tag?: string;
  field?: string;
  value?: string;
  percentage?: number;
  nameVariable?: string;
  emailVariable?: string;
  companyVariable?: string;
  note?: string;
  /** Where the main output goes: empty = the next step, END_TARGET = finish, otherwise a step id. */
  next?: string;
  /** The second output: a question's "no reply", a condition's "otherwise", a split's B side. */
  altNext?: string;
};

export const END_TARGET = "__end";
export const MAX_STEPS = 30;
export const MAX_RULES = 5;
export const MAX_MINUTES = 43_200; // 30 days, Zernio's limit for waits and delays

export const STEP_INFO: Record<StepType, { label: string; description: string }> = {
  message: {
    label: "Send a message",
    description: "Send text, optionally with quick-reply options or link buttons.",
  },
  ask: {
    label: "Ask a question",
    description: "Send a question and wait for the answer, saved under a name.",
  },
  condition: {
    label: "Check a condition",
    description: "Go to different steps depending on an answer or a tag.",
  },
  delay: { label: "Wait", description: "Pause before the next step." },
  add_tag: { label: "Add a tag", description: "Tag the contact in Zernio." },
  remove_tag: { label: "Remove a tag", description: "Remove a tag from the contact." },
  set_field: {
    label: "Save a contact field",
    description: "Store a value on the contact in Zernio.",
  },
  split: {
    label: "A/B split",
    description: "Send a share of people one way and the rest another way.",
  },
  save_lead: {
    label: "Create a CRM lead",
    description: "Create or update a lead in the CRM with the answers collected so far.",
  },
  handoff: {
    label: "Hand over to a person",
    description: "Stop the automation and flag the chat for someone to reply.",
  },
  end: { label: "Finish", description: "End the automation." },
};

/** Variables Zernio always provides that conditions may check. */
export const BUILTIN_VARIABLES = [
  "lastMessage",
  "contact.name",
  "contact.phone",
  "contact.email",
  "contact.handle",
] as const;

const RESERVED_VARIABLES = new Set([
  "name",
  "phone",
  "handle",
  "conversationId",
  "end",
  "crm",
  "lastMessage",
  "inboundText",
  "triggerText",
  "contact",
  "comment",
  "postback",
  "quickReply",
  "referral",
  "story",
  "reaction",
]);
const VARIABLE_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;
const ID_PATTERN = /^[a-zA-Z0-9_]{1,24}$/;
const FIELD_PATTERN = /^[a-zA-Z0-9_]{1,40}$/;

/** Steps whose output can't continue (the run stops there). */
export function isTerminalStep(type: StepType) {
  return type === "handoff" || type === "end";
}

/** Answers saved by "Ask a question" steps, in step order, without repeats. */
export function workflowVariables(steps: WorkflowStep[]): Array<{ name: string; label: string }> {
  const seen = new Map<string, string>();
  for (const step of steps) {
    const name = step.type === "ask" ? step.saveAs?.trim() : undefined;
    if (name && VARIABLE_PATTERN.test(name) && !RESERVED_VARIABLES.has(name) && !seen.has(name)) {
      seen.set(name, step.text?.trim() || name);
    }
  }
  return Array.from(seen, ([name, label]) => ({ name, label }));
}

export function stepTitle(step: WorkflowStep, index: number) {
  return `Step ${index + 1} (${STEP_INFO[step.type]?.label ?? step.type})`;
}

/** Everything wrong with a list of steps, each problem naming its step. */
export function validateSteps(steps: WorkflowStep[], platform: string): string[] {
  const problems: string[] = [];
  if (steps.length === 0) return ["Add at least one step."];
  if (steps.length > MAX_STEPS) problems.push(`Use at most ${MAX_STEPS} steps.`);
  const indexById = new Map<string, number>();
  steps.forEach((step, index) => {
    if (!ID_PATTERN.test(step.id) || indexById.has(step.id))
      problems.push(`${stepTitle(step, index)}: internal id is invalid; delete and re-add it.`);
    indexById.set(step.id, index);
  });
  const variables = new Set(workflowVariables(steps).map((v) => v.name));
  const buttonsAllowed = platform === "instagram" || platform === "facebook";

  const checkTarget = (target: string | undefined, index: number, title: string, what: string) => {
    if (!target || target === END_TARGET) return;
    const to = indexById.get(target);
    if (to === undefined) {
      problems.push(`${title}: "${what}" points to a step that no longer exists.`);
      return;
    }
    // Jumping back could loop forever without anyone replying, so only questions (which wait) can be jumped back to.
    if (to <= index && steps[to].type !== "ask")
      problems.push(`${title}: "${what}" can only go back to a question step.`);
  };

  steps.forEach((step, index) => {
    const title = stepTitle(step, index);
    const text = step.text?.trim() ?? "";
    if (step.type === "message" || step.type === "ask") {
      if (!text) problems.push(`${title}: write the message.`);
      const quick = (step.quickReplies ?? []).map((q) => q.trim()).filter(Boolean);
      const buttons = step.buttons ?? [];
      if ((quick.length || buttons.length) && !buttonsAllowed)
        problems.push(`${title}: options and buttons only work on Instagram and Facebook.`);
      if (quick.length && buttons.length)
        problems.push(`${title}: use quick replies or link buttons, not both.`);
      if (quick.length > 13) problems.push(`${title}: at most 13 quick replies.`);
      if (quick.some((q) => q.length > 20))
        problems.push(`${title}: quick replies can be at most 20 characters.`);
      if (buttons.length > 3) problems.push(`${title}: at most 3 buttons.`);
      if (
        buttons.some(
          (b) => !b.title.trim() || b.title.length > 20 || !/^https?:\/\//i.test(b.url.trim()),
        )
      ) {
        problems.push(
          `${title}: each button needs a label (up to 20 characters) and a link starting with https://.`,
        );
      }
      if (text.length > (buttons.length ? 640 : 2000))
        problems.push(
          `${title}: the message is too long (${buttons.length ? 640 : 2000} characters max).`,
        );
    }
    if (step.type === "ask") {
      const name = step.saveAs?.trim() ?? "";
      if (!VARIABLE_PATTERN.test(name))
        problems.push(
          `${title}: save the answer under a name of letters, numbers or _ (starting with a letter).`,
        );
      else if (RESERVED_VARIABLES.has(name))
        problems.push(`${title}: "${name}" is reserved; choose another name.`);
      const timeout = step.timeoutMinutes ?? 1440;
      if (!Number.isInteger(timeout) || timeout < 1 || timeout > MAX_MINUTES)
        problems.push(`${title}: wait between 1 minute and 30 days for a reply.`);
    }
    if (step.type === "condition") {
      const rules = step.rules ?? [];
      if (rules.length === 0) problems.push(`${title}: add at least one rule.`);
      if (rules.length > MAX_RULES) problems.push(`${title}: at most ${MAX_RULES} rules.`);
      const ruleIds = new Set<string>();
      rules.forEach((rule, r) => {
        const label = `${title}, rule ${r + 1}`;
        if (!ID_PATTERN.test(rule.id) || rule.id === "default" || ruleIds.has(rule.id))
          problems.push(`${label}: internal id is invalid; delete and re-add it.`);
        ruleIds.add(rule.id);
        const tagRule = rule.operator === "has_tag" || rule.operator === "not_has_tag";
        if (!(CONDITION_OPERATORS as readonly string[]).includes(rule.operator))
          problems.push(`${label}: choose a check.`);
        if (
          !tagRule &&
          !variables.has(rule.variable) &&
          !(BUILTIN_VARIABLES as readonly string[]).includes(rule.variable)
        ) {
          problems.push(`${label}: choose an answer to check.`);
        }
        if (rule.operator !== "exists" && rule.operator !== "not_exists" && !rule.value?.trim())
          problems.push(`${label}: enter the value to compare with.`);
        if (
          (rule.operator === "greater_than" || rule.operator === "less_than") &&
          !Number.isFinite(Number(rule.value))
        ) {
          problems.push(`${label}: "more than" and "less than" need a number.`);
        }
        checkTarget(rule.next, index, title, `rule ${r + 1}`);
      });
    }
    if (step.type === "delay") {
      const minutes = step.delayMinutes ?? 0;
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES)
        problems.push(`${title}: wait between 1 minute and 30 days.`);
    }
    if (
      (step.type === "add_tag" || step.type === "remove_tag") &&
      (!step.tag?.trim() || step.tag.trim().length > 50)
    ) {
      problems.push(`${title}: enter a tag (up to 50 characters).`);
    }
    if (step.type === "set_field") {
      if (!FIELD_PATTERN.test(step.field?.trim() ?? ""))
        problems.push(`${title}: the field name can only use letters, numbers and _.`);
      if (!step.value?.trim()) problems.push(`${title}: enter the value to save.`);
    }
    if (step.type === "split") {
      const pct = step.percentage ?? 50;
      if (!Number.isInteger(pct) || pct < 1 || pct > 99)
        problems.push(`${title}: the A share must be between 1% and 99%.`);
    }
    if (step.type === "save_lead") {
      for (const [field, label] of [
        ["nameVariable", "name"],
        ["emailVariable", "email"],
        ["companyVariable", "company"],
      ] as const) {
        const value = step[field];
        if (value && !variables.has(value))
          problems.push(`${title}: the ${label} answer no longer exists.`);
      }
    }
    if (step.type === "handoff" && (step.note?.length ?? 0) > 500)
      problems.push(`${title}: the note can be at most 500 characters.`);
    if (!isTerminalStep(step.type)) checkTarget(step.next, index, title, "then");
    if (step.type === "ask") checkTarget(step.altNext, index, title, "if no reply");
    if (step.type === "condition") checkTarget(step.altNext, index, title, "otherwise");
    if (step.type === "split") checkTarget(step.altNext, index, title, "B");
  });
  return problems;
}

function messageConfig(step: WorkflowStep) {
  const quick = (step.quickReplies ?? []).map((q) => q.trim()).filter(Boolean);
  const buttons = (step.buttons ?? []).filter((b) => b.title.trim() && b.url.trim());
  return {
    messageType: "text",
    text: (step.text ?? "").trim(),
    ...(quick.length ? { quickReplies: quick.map((title) => ({ title, payload: title })) } : {}),
    ...(!quick.length && buttons.length
      ? { buttons: buttons.map((b) => ({ type: "url", title: b.title.trim(), url: b.url.trim() })) }
      : {}),
  };
}

/** The Zernio workflow graph for an advanced (custom steps) automation. */
export function buildCustomWorkflowGraph(
  c: AutomationConfig,
  capture?: { url: string; secret: string },
): { nodes: Node[]; edges: Edge[]; entryNodeId: string } {
  const steps = c.steps ?? [];
  const nodes: Node[] = [triggerNode(c)];
  const edges: Edge[] = [];
  const link = (source: string, target: string, sourceHandle?: string) =>
    edges.push({
      id: `${source}-${sourceHandle ?? "out"}-${target}`,
      source,
      target,
      ...(sourceHandle ? { sourceHandle } : {}),
    });
  const nodeId = (step: WorkflowStep) => `s_${step.id}`;
  const byId = new Map(steps.map((step) => [step.id, step]));
  let needsEnd = false;
  const resolve = (target: string | undefined, index: number) => {
    const jump = target && target !== END_TARGET ? byId.get(target) : undefined;
    if (jump) return nodeId(jump);
    const following = !target ? steps[index + 1] : undefined;
    if (following) return nodeId(following);
    needsEnd = true;
    return "end";
  };
  const keys = captureKeysFor(workflowVariables(steps).map((v) => v.name));

  link("trigger", steps.length ? nodeId(steps[0]) : resolve(END_TARGET, -1));
  steps.forEach((step, index) => {
    const id = nodeId(step);
    const y = 120 + index * 140;
    const at = { x: 0, y };
    switch (step.type) {
      case "message":
        nodes.push({ id, type: "send_message", position: at, config: messageConfig(step) });
        link(id, resolve(step.next, index));
        break;
      case "ask": {
        const wait = `${id}_wait`;
        nodes.push({ id, type: "send_message", position: at, config: messageConfig(step) });
        nodes.push({
          id: wait,
          type: "wait_for_reply",
          position: { x: 0, y: y + 60 },
          config: { timeoutMinutes: step.timeoutMinutes ?? 1440, saveAs: step.saveAs?.trim() },
        });
        link(id, wait);
        link(wait, resolve(step.next, index), "reply");
        link(wait, resolve(step.altNext, index), "timeout");
        break;
      }
      case "condition": {
        const rules = step.rules ?? [];
        nodes.push({
          id,
          type: "condition",
          position: at,
          config: {
            rules: rules.map((rule) => {
              const tagRule = rule.operator === "has_tag" || rule.operator === "not_has_tag";
              return {
                id: rule.id,
                variable: tagRule ? "contact.tags" : rule.variable,
                operator: rule.operator,
                ...(rule.operator === "exists" || rule.operator === "not_exists"
                  ? {}
                  : { value: (rule.value ?? "").trim() }),
              };
            }),
          },
        });
        rules.forEach((rule) => link(id, resolve(rule.next, index), rule.id));
        link(id, resolve(step.altNext, index), "default");
        break;
      }
      case "delay":
        nodes.push({
          id,
          type: "delay",
          position: at,
          config: { delayMinutes: step.delayMinutes ?? 60 },
        });
        link(id, resolve(step.next, index));
        break;
      case "add_tag":
      case "remove_tag":
        nodes.push({ id, type: step.type, position: at, config: { tag: (step.tag ?? "").trim() } });
        link(id, resolve(step.next, index));
        break;
      case "set_field":
        nodes.push({
          id,
          type: "set_field",
          position: at,
          config: { field: (step.field ?? "").trim(), value: (step.value ?? "").trim() },
        });
        link(id, resolve(step.next, index));
        break;
      case "split":
        nodes.push({
          id,
          type: "a_b_split",
          position: at,
          config: { percentage: step.percentage ?? 50 },
        });
        link(id, resolve(step.next, index), "a");
        link(id, resolve(step.altNext, index), "b");
        break;
      case "save_lead": {
        if (!capture) throw new Error("Creating a lead needs the CRM webhook address.");
        nodes.push(captureWebhookNode(id, capture, keys, y));
        const after = resolve(step.next, index);
        link(id, after, "success");
        link(id, after, "error");
        break;
      }
      case "handoff":
        nodes.push({
          id,
          type: "handoff",
          position: at,
          config: { note: step.note?.trim() || "Please follow up on this chat." },
        });
        break;
      case "end":
        nodes.push({ id, type: "end", position: at });
        break;
    }
  });
  if (needsEnd)
    nodes.push({ id: "end", type: "end", position: { x: 300, y: 120 + steps.length * 140 } });
  return { nodes, edges, entryNodeId: "trigger" };
}

/** Whether a steps automation posts answers back to the CRM (and so needs a capture token). */
export function stepsCreateLeads(steps: WorkflowStep[] | undefined) {
  return (steps ?? []).some((step) => step.type === "save_lead");
}

/** The settings of the first "Create a CRM lead" step (which answers hold the name, email and company). */
export function leadMapping(steps: WorkflowStep[] | undefined) {
  const step = (steps ?? []).find((s) => s.type === "save_lead");
  return {
    nameVariable: step?.nameVariable,
    emailVariable: step?.emailVariable,
    companyVariable: step?.companyVariable,
  };
}

/** Turns a simple template into steps, so it can be opened in the advanced editor. */
export function templateToSteps(template: AutomationTemplate, c: AutomationConfig): WorkflowStep[] {
  if (template === "custom_workflow") return c.steps ?? [];
  if (template === "dm_auto_reply") {
    return [
      { id: "s1", type: "message", text: c.replyText ?? "" },
      c.handoff
        ? { id: "s2", type: "handoff", note: "Auto-reply sent. Please follow up." }
        : { id: "s2", type: "end" },
    ];
  }
  if (template === "lead_capture") {
    const questions = (c.questions ?? [])
      .map((q) => q.question.trim())
      .filter(Boolean)
      .slice(0, MAX_QUESTIONS);
    const steps: WorkflowStep[] = questions.map((question, i) => ({
      id: `s${i + 1}`,
      type: "ask",
      text: question,
      saveAs: `answer${i + 1}`,
      timeoutMinutes: 1440,
      altNext: END_TARGET,
    }));
    const n = steps.length;
    steps.push({ id: `s${n + 1}`, type: "save_lead" });
    steps.push({ id: `s${n + 2}`, type: "message", text: c.thankYou ?? "Thank you!" });
    steps.push({ id: `s${n + 3}`, type: "end" });
    return steps;
  }
  return [];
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
    edges.push({
      id: `${source}-${sourceHandle ?? "out"}-${target}`,
      source,
      target,
      ...(sourceHandle ? { sourceHandle } : {}),
    });

  if (template === "dm_auto_reply") {
    nodes.push(text("reply", c.replyText ?? "", 120));
    link("trigger", "reply");
    if (c.handoff) {
      nodes.push({
        id: "handoff",
        type: "handoff",
        position: { x: 0, y: 240 },
        config: { note: "Auto-reply sent. Please follow up." },
      });
      link("reply", "handoff");
    } else {
      nodes.push({ id: "end", type: "end", position: { x: 0, y: 240 } });
      link("reply", "end");
    }
    return { nodes, edges, entryNodeId: "trigger" };
  }

  if (!capture) throw new Error("Lead capture needs the CRM webhook address.");
  const questions = (c.questions ?? [])
    .map((q) => q.question.trim())
    .filter(Boolean)
    .slice(0, MAX_QUESTIONS);
  let previous = "trigger";
  let previousHandle: string | undefined;
  let y = 120;
  questions.forEach((question, index) => {
    const ask = `ask${index + 1}`;
    const wait = `wait${index + 1}`;
    nodes.push(text(ask, question, y));
    nodes.push({
      id: wait,
      type: "wait_for_reply",
      position: { x: 0, y: y + 60 },
      config: { timeoutMinutes: 1440, saveAs: `answer${index + 1}` },
    });
    link(previous, ask, previousHandle);
    link(ask, wait);
    link(wait, "timeout_end", "timeout");
    previous = wait;
    previousHandle = "reply";
    y += 140;
  });
  nodes.push(captureWebhookNode("crm", capture, captureKeys(questions.length), y));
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
    dm && c.buttonTitle?.trim() && c.buttonUrl?.trim()
      ? [{ type: "url", title: c.buttonTitle.trim(), url: c.buttonUrl.trim() }]
      : undefined;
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
      return Object.fromEntries(
        keys.map((key) => [
          key,
          typeof parsed[key] === "string" ? (parsed[key] as string).trim() : "",
        ]),
      );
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

export const AUTOMATION_TEMPLATE_INFO: Record<
  AutomationTemplate,
  { title: string; description: string }
> = {
  comment_reply: {
    title: "Reply to comments",
    description:
      "When someone comments (optionally with a keyword) on your posts, send them a private message and/or reply publicly.",
  },
  dm_auto_reply: {
    title: "Auto-reply to messages",
    description:
      "Answer incoming WhatsApp, Instagram, Facebook or Telegram messages straight away: every message or only ones with keywords.",
  },
  lead_capture: {
    title: "Capture a lead",
    description:
      "Ask a few questions in the chat and create the person as a lead in the CRM with their answers.",
  },
  custom_workflow: {
    title: "Build your own steps",
    description:
      "Advanced: chain messages, questions, conditions, waits, tags and lead creation, with jumps between steps.",
  },
};
