import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCommentAutomation,
  buildWorkflowGraph,
  captureBodyTemplate,
  captureKeys,
  parseCaptureBody,
  validateAutomation,
} from "../convex/automations.lib.ts";

test("validateAutomation explains what's missing for each template", () => {
  assert.deepEqual(
    validateAutomation({ name: "", template: "dm_auto_reply", platform: "whatsapp", config: {} }),
    ["Give the automation a name.", "Write the automatic reply."],
  );
  assert.ok(
    validateAutomation({ name: "x", template: "comment_reply", platform: "whatsapp", config: { commentReply: "Hi" } }).includes(
      "That account can't run this kind of automation.",
    ),
  );
  assert.ok(
    validateAutomation({ name: "x", template: "comment_reply", platform: "linkedin", config: { dmMessage: "Hi" } }).includes(
      "Write the public reply.",
    ),
  );
  assert.ok(
    validateAutomation({ name: "x", template: "comment_reply", platform: "instagram", config: { dmMessage: "Hi", buttonTitle: "Shop" } }).some((p) =>
      p.includes("button"),
    ),
  );
  assert.ok(
    validateAutomation({ name: "x", template: "dm_auto_reply", platform: "instagram", config: { replyText: "Hi", triggerMatch: "contains" } }).includes(
      "Add at least one keyword, or choose to answer every message.",
    ),
  );
  assert.deepEqual(
    validateAutomation({ name: "x", template: "lead_capture", platform: "whatsapp", config: { questions: [], thankYou: "" } }),
    ["Add at least one question.", "Write the thank-you message sent at the end."],
  );
  assert.deepEqual(
    validateAutomation({ name: "x", template: "dm_auto_reply", platform: "facebook", config: { replyText: "Thanks!", cooldownHours: 24 } }),
    [],
  );
});

test("DM auto-reply graph: trigger -> reply -> end (or handoff)", () => {
  const graph = buildWorkflowGraph("dm_auto_reply", { replyText: " Thanks! ", triggerKeywords: ["price", " price "], triggerMatch: "contains" });
  assert.equal(graph.entryNodeId, "trigger");
  assert.deepEqual(graph.nodes.map((n) => [n.id, n.type]), [
    ["trigger", "trigger"],
    ["reply", "send_message"],
    ["end", "end"],
  ]);
  assert.deepEqual(graph.nodes[0].config, {
    triggerType: "inbound_message",
    keywords: ["price"],
    matchType: "contains",
    onlyFirstMessage: false,
    cooldownHours: 24,
  });
  assert.deepEqual(graph.nodes[1].config, { messageType: "text", text: "Thanks!" });
  const all = buildWorkflowGraph("dm_auto_reply", { replyText: "Hi", handoff: true, triggerMatch: "contains" });
  assert.equal((all.nodes[0].config as { matchType: string }).matchType, "any");
  assert.equal(all.nodes[2].type, "handoff");
});

test("Lead capture graph asks each question, posts answers to the CRM, then thanks", () => {
  const graph = buildWorkflowGraph(
    "lead_capture",
    { questions: [{ question: "Your name?" }, { question: "Your school?" }], thankYou: "Thanks, we'll be in touch." },
    { url: "https://x.convex.site/zernio-automation-webhook?a=tok", secret: "sec" },
  );
  const ids = graph.nodes.map((n) => n.id);
  assert.deepEqual(ids, ["trigger", "ask1", "wait1", "ask2", "wait2", "crm", "thanks", "end", "timeout_end"]);
  const edge = (source: string, handle?: string) => graph.edges.find((e) => e.source === source && (e.sourceHandle ?? undefined) === handle)?.target;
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
  assert.throws(() => buildWorkflowGraph("lead_capture", { questions: [{ question: "Q" }], thankYou: "T" }));
});

test("parseCaptureBody reads clean JSON and JSON broken by quotes in replies", () => {
  const keys = captureKeys(2);
  assert.equal(captureBodyTemplate(0), '{"name":"{{contact.name}}","phone":"{{contact.phone}}","handle":"{{contact.handle}}","conversationId":"{{conversationId}}","end":"1"}');
  const clean = parseCaptureBody('{"name":"Jane","phone":"+27821234567","handle":"","conversationId":"c1","answer1":"Acme","answer2":"Soon","end":"1"}', keys);
  assert.deepEqual(clean, { name: "Jane", phone: "+27821234567", handle: "", conversationId: "c1", answer1: "Acme", answer2: "Soon", end: "1" });
  const broken = parseCaptureBody('{"name":"Jane "JJ" Doe","phone":"","handle":"jane","conversationId":"c2","answer1":"We need "50" laptops","answer2":"Next month","end":"1"}', keys);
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
    config: { keywords: ["price", "PRICE "], matchMode: "word", dmMessage: " Here you go ", buttonTitle: "Shop", buttonUrl: "https://x.co", commentReply: "Sent you a DM!" },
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
    config: { dmMessage: "ignored", commentReply: "Thanks for commenting!", zernioPostId: "post_1" },
    isActive: true,
  });
  assert.equal("dmMessage" in li, false);
  assert.equal(li.postId, "post_1");
  assert.deepEqual(li.keywords, []);
});
