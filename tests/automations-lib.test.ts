import assert from "node:assert/strict";
import test from "node:test";
import {
  END_TARGET,
  buildCommentAutomation,
  buildCustomWorkflowGraph,
  buildWorkflowGraph,
  captureBodyTemplate,
  captureFields,
  captureKeys,
  captureKeysFor,
  leadMapping,
  parseCaptureBody,
  stepsCreateLeads,
  templateToSteps,
  validateAutomation,
  validateSteps,
  type WorkflowStep,
} from "../convex/automations.lib.ts";

test("validateAutomation explains what's missing for each template", () => {
  assert.deepEqual(
    validateAutomation({ name: "", template: "dm_auto_reply", platform: "whatsapp", config: {} }),
    ["Give the automation a name.", "Write the automatic reply."],
  );
  assert.ok(
    validateAutomation({
      name: "x",
      template: "comment_reply",
      platform: "whatsapp",
      config: { commentReply: "Hi" },
    }).includes("That account can't run this kind of automation."),
  );
  assert.ok(
    validateAutomation({
      name: "x",
      template: "comment_reply",
      platform: "linkedin",
      config: { dmMessage: "Hi" },
    }).includes("Write the public reply."),
  );
  assert.ok(
    validateAutomation({
      name: "x",
      template: "comment_reply",
      platform: "instagram",
      config: { dmMessage: "Hi", buttonTitle: "Shop" },
    }).some((p) => p.includes("button")),
  );
  assert.ok(
    validateAutomation({
      name: "x",
      template: "dm_auto_reply",
      platform: "instagram",
      config: { replyText: "Hi", triggerMatch: "contains" },
    }).includes("Add at least one keyword, or choose to answer every message."),
  );
  assert.deepEqual(
    validateAutomation({
      name: "x",
      template: "lead_capture",
      platform: "whatsapp",
      config: { questions: [], thankYou: "" },
    }),
    ["Add at least one question.", "Write the thank-you message sent at the end."],
  );
  assert.deepEqual(
    validateAutomation({
      name: "x",
      template: "dm_auto_reply",
      platform: "facebook",
      config: { replyText: "Thanks!", cooldownHours: 24 },
    }),
    [],
  );
});

test("DM auto-reply graph: trigger -> reply -> end (or handoff)", () => {
  const graph = buildWorkflowGraph("dm_auto_reply", {
    replyText: " Thanks! ",
    triggerKeywords: ["price", " price "],
    triggerMatch: "contains",
  });
  assert.equal(graph.entryNodeId, "trigger");
  assert.deepEqual(
    graph.nodes.map((n) => [n.id, n.type]),
    [
      ["trigger", "trigger"],
      ["reply", "send_message"],
      ["end", "end"],
    ],
  );
  assert.deepEqual(graph.nodes[0].config, {
    triggerType: "inbound_message",
    keywords: ["price"],
    matchType: "contains",
    onlyFirstMessage: false,
    cooldownHours: 24,
  });
  assert.deepEqual(graph.nodes[1].config, { messageType: "text", text: "Thanks!" });
  const all = buildWorkflowGraph("dm_auto_reply", {
    replyText: "Hi",
    handoff: true,
    triggerMatch: "contains",
  });
  assert.equal((all.nodes[0].config as { matchType: string }).matchType, "any");
  assert.equal(all.nodes[2].type, "handoff");
});

test("Lead capture graph asks each question, posts answers to the CRM, then thanks", () => {
  const graph = buildWorkflowGraph(
    "lead_capture",
    {
      questions: [{ question: "Your name?" }, { question: "Your school?" }],
      thankYou: "Thanks, we'll be in touch.",
    },
    { url: "https://x.convex.site/zernio-automation-webhook?a=tok", secret: "sec" },
  );
  const ids = graph.nodes.map((n) => n.id);
  assert.deepEqual(ids, [
    "trigger",
    "ask1",
    "wait1",
    "ask2",
    "wait2",
    "crm",
    "thanks",
    "end",
    "timeout_end",
  ]);
  const edge = (source: string, handle?: string) =>
    graph.edges.find((e) => e.source === source && (e.sourceHandle ?? undefined) === handle)
      ?.target;
  assert.equal(edge("trigger"), "ask1");
  assert.equal(edge("wait1", "reply"), "ask2");
  assert.equal(edge("wait1", "timeout"), "timeout_end");
  assert.equal(edge("wait2", "reply"), "crm");
  assert.equal(edge("crm", "success"), "thanks");
  assert.equal(edge("crm", "error"), "thanks");
  const hook = graph.nodes.find((n) => n.id === "crm")!.config as Record<string, unknown>;
  assert.equal(hook.url, "https://x.convex.site/zernio-automation-webhook?a=tok");
  assert.deepEqual(hook.headers, { "Content-Type": "application/json", "X-CRM-Token": "sec" });
  assert.equal(
    hook.bodyTemplate,
    '{"name":"{{contact.name}}","phone":"{{contact.phone}}","handle":"{{contact.handle}}","conversationId":"{{conversationId}}","answer1":"{{answer1}}","answer2":"{{answer2}}","end":"1"}',
  );
  assert.throws(() =>
    buildWorkflowGraph("lead_capture", { questions: [{ question: "Q" }], thankYou: "T" }),
  );
});

test("parseCaptureBody reads clean JSON and JSON broken by quotes in replies", () => {
  const keys = captureKeys(2);
  assert.equal(
    captureBodyTemplate(0),
    '{"name":"{{contact.name}}","phone":"{{contact.phone}}","handle":"{{contact.handle}}","conversationId":"{{conversationId}}","end":"1"}',
  );
  const clean = parseCaptureBody(
    '{"name":"Jane","phone":"+27821234567","handle":"","conversationId":"c1","answer1":"Acme","answer2":"Soon","end":"1"}',
    keys,
  );
  assert.deepEqual(clean, {
    name: "Jane",
    phone: "+27821234567",
    handle: "",
    conversationId: "c1",
    answer1: "Acme",
    answer2: "Soon",
    end: "1",
  });
  const broken = parseCaptureBody(
    '{"name":"Jane "JJ" Doe","phone":"","handle":"jane","conversationId":"c2","answer1":"We need "50" laptops","answer2":"Next month","end":"1"}',
    keys,
  );
  assert.equal(broken.name, 'Jane "JJ" Doe');
  assert.equal(broken.answer1, 'We need "50" laptops');
  assert.equal(broken.answer2, "Next month");
  assert.equal(broken.handle, "jane");
});

test("buildCommentAutomation only DMs on Instagram/Facebook and stays inactive", () => {
  const ig = buildCommentAutomation({
    name: " Price DM ",
    platform: "instagram",
    zernioAccountId: "acc",
    profileId: "prof",
    config: {
      keywords: ["price", "PRICE "],
      matchMode: "word",
      dmMessage: " Here you go ",
      buttonTitle: "Shop",
      buttonUrl: "https://x.co",
      commentReply: "Sent you a DM!",
    },
    isActive: false,
  });
  assert.deepEqual(ig, {
    profileId: "prof",
    accountId: "acc",
    name: "Price DM",
    trigger: "comment",
    keywords: ["price", "PRICE"],
    matchMode: "word",
    dmMessage: "Here you go",
    buttons: [{ type: "url", title: "Shop", url: "https://x.co" }],
    commentReply: "Sent you a DM!",
    repeatPolicy: { mode: "once" },
    isActive: false,
  });
  const li = buildCommentAutomation({
    name: "Thanks",
    platform: "linkedin",
    zernioAccountId: "acc2",
    profileId: "prof",
    config: {
      dmMessage: "ignored",
      commentReply: "Thanks for commenting!",
      zernioPostId: "post_1",
    },
    isActive: true,
  });
  assert.equal("dmMessage" in li, false);
  assert.equal(li.postId, "post_1");
  assert.deepEqual(li.keywords, []);
});

// ---------------------------------------------------------------------------------------------------
// Advanced steps editor

const leadSteps: WorkflowStep[] = [
  {
    id: "s1",
    type: "ask",
    text: "What's your school?",
    saveAs: "school",
    timeoutMinutes: 60,
    altNext: END_TARGET,
  },
  {
    id: "s2",
    type: "condition",
    rules: [{ id: "r1", variable: "school", operator: "contains", value: "high", next: "s4" }],
  },
  { id: "s3", type: "add_tag", tag: "primary" },
  { id: "s4", type: "save_lead", companyVariable: "school" },
  { id: "s5", type: "handoff", note: "Call them" },
];

test("validateSteps accepts a valid flow and names the broken step", () => {
  assert.deepEqual(validateSteps(leadSteps, "whatsapp"), []);
  assert.deepEqual(
    validateAutomation({
      name: "x",
      template: "custom_workflow",
      platform: "whatsapp",
      config: { steps: leadSteps },
    }),
    [],
  );
  assert.deepEqual(validateSteps([], "whatsapp"), ["Add at least one step."]);
  const problems = validateSteps(
    [
      { id: "a", type: "message", text: "" },
      { id: "b", type: "delay", delayMinutes: 0, next: "a" },
      { id: "c", type: "ask", text: "Q", saveAs: "phone" },
      { id: "d", type: "message", text: "Hi", quickReplies: ["Yes"] },
    ],
    "whatsapp",
  );
  assert.ok(problems.includes("Step 1 (Send a message): write the message."));
  assert.ok(problems.some((p) => p.startsWith("Step 2 (Wait): wait between")));
  assert.ok(problems.includes('Step 2 (Wait): "then" can only go back to a question step.'));
  assert.ok(
    problems.includes('Step 3 (Ask a question): "phone" is reserved; choose another name.'),
  );
  assert.ok(
    problems.includes(
      "Step 4 (Send a message): options and buttons only work on Instagram and Facebook.",
    ),
  );
  assert.deepEqual(
    validateSteps([{ id: "a", type: "message", text: "Hi", quickReplies: ["Yes"] }], "instagram"),
    [],
  );
  // Jumping back to a question is allowed (it waits for a reply).
  assert.deepEqual(
    validateSteps(
      [{ ...leadSteps[0] }, { id: "x", type: "message", text: "Again", next: "s1" }],
      "whatsapp",
    ),
    [],
  );
  assert.ok(
    validateSteps(
      [
        {
          id: "a",
          type: "condition",
          rules: [{ id: "r1", variable: "nope", operator: "equals", value: "1" }],
        },
      ],
      "whatsapp",
    ).includes("Step 1 (Check a condition), rule 1: choose an answer to check."),
  );
});

test("buildCustomWorkflowGraph wires steps, jumps, branches and the CRM webhook", () => {
  const graph = buildCustomWorkflowGraph(
    { triggerMatch: "any", steps: leadSteps },
    { url: "https://crm.example/zernio-automation-webhook?a=t", secret: "sec" },
  );
  const edge = (source: string, handle?: string) =>
    graph.edges
      .filter((e) => e.source === source && (e.sourceHandle ?? undefined) === handle)
      .map((e) => e.target);
  assert.deepEqual(edge("trigger"), ["s_s1"]);
  assert.deepEqual(edge("s_s1"), ["s_s1_wait"]);
  assert.deepEqual(edge("s_s1_wait", "reply"), ["s_s2"]);
  assert.deepEqual(edge("s_s1_wait", "timeout"), ["end"]);
  assert.deepEqual(edge("s_s2", "r1"), ["s_s4"]);
  assert.deepEqual(edge("s_s2", "default"), ["s_s3"]);
  assert.deepEqual(edge("s_s3"), ["s_s4"]);
  assert.deepEqual(edge("s_s4", "success"), ["s_s5"]);
  assert.deepEqual(edge("s_s4", "error"), ["s_s5"]);
  assert.deepEqual(edge("s_s5"), []);
  const webhook = graph.nodes.find((n) => n.id === "s_s4");
  assert.equal(webhook?.type, "webhook");
  assert.equal(
    (webhook?.config as { bodyTemplate: string }).bodyTemplate,
    '{"name":"{{contact.name}}","phone":"{{contact.phone}}","handle":"{{contact.handle}}","conversationId":"{{conversationId}}","school":"{{school}}","end":"1"}',
  );
  const condition = graph.nodes.find((n) => n.id === "s_s2");
  assert.deepEqual(condition?.config, {
    rules: [{ id: "r1", variable: "school", operator: "contains", value: "high" }],
  });
  assert.equal(graph.nodes.filter((n) => n.id === "end").length, 1);
  assert.equal(new Set(graph.edges.map((e) => e.id)).size, graph.edges.length);
  assert.throws(() => buildCustomWorkflowGraph({ steps: leadSteps }));
});

test("templateToSteps turns a lead-capture template into an equivalent flow", () => {
  const steps = templateToSteps("lead_capture", {
    questions: [{ question: "Name?" }, { question: "School?" }],
    thankYou: "Thanks",
  });
  assert.deepEqual(
    steps.map((s) => s.type),
    ["ask", "ask", "save_lead", "message", "end"],
  );
  assert.deepEqual(validateSteps(steps, "whatsapp"), []);
  assert.deepEqual(captureFields("custom_workflow", { steps }), [
    { key: "answer1", label: "Name?" },
    { key: "answer2", label: "School?" },
  ]);
  assert.deepEqual(captureKeysFor(["answer1", "answer2"]), captureKeys(2));
  assert.equal(stepsCreateLeads(steps), true);
  assert.deepEqual(leadMapping(leadSteps), {
    nameVariable: undefined,
    emailVariable: undefined,
    companyVariable: "school",
  });
});
