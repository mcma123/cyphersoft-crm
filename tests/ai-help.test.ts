import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  HELP_ARTICLES,
  HELP_TARGETS,
  findHelpArticles,
  resolveHelpTarget,
  type HelpAccess,
} from "../convex/ai/helpArticles.lib.ts";

const everything: HelpAccess = {
  any: true,
  leads_view: true,
  leads_create: true,
  leads_edit: true,
  tasks_view: true,
  tasks_create: true,
  calendar_edit: true,
  quotes_view: true,
  deals_view: true,
  demos_edit: true,
  lead_hunter: true,
  conversations: true,
  social: true,
  automations: true,
  messages: true,
  admin: true,
};
const salesperson: HelpAccess = { ...everything, social: false, admin: false };
const stockManager: HelpAccess = {
  any: true,
  leads_view: true,
  leads_create: false,
  leads_edit: false,
  tasks_view: false,
  tasks_create: false,
  calendar_edit: false,
  quotes_view: true,
  deals_view: false,
  demos_edit: false,
  lead_hunter: true,
  conversations: false,
  social: false,
  automations: true,
  messages: true,
  admin: false,
};

test("questions find the right article", () => {
  assert.equal(findHelpArticles("how do I create a lead", everything)[0]?.id, "create-lead");
  assert.equal(findHelpArticles("connect my google calendar", everything)[0]?.id, "connect-google");
  assert.equal(findHelpArticles("import leads from excel", everything)[0]?.id, "import-leads");
  assert.equal(findHelpArticles("change my password", everything)[0]?.id, "change-password");
  assert.deepEqual(findHelpArticles("xyzzy plugh", everything), []);
  assert.equal(findHelpArticles("how do I connect fathom", everything)[0]?.id, "connect-fathom");
  assert.equal(findHelpArticles("find leads with lead hunter", everything)[0]?.id, "lead-hunter-b2b");
  assert.equal(findHelpArticles("scrape businesses from google maps", everything)[0]?.id, "lead-hunter-maps");
  assert.equal(findHelpArticles("schedule a linkedin post", everything)[0]?.id, "social-post");
  assert.equal(findHelpArticles("set up a whatsapp auto reply automation", everything)[0]?.id, "build-automation");
  assert.equal(findHelpArticles("turn off notification emails", everything)[0]?.id, "notification-emails");
  assert.equal(findHelpArticles("how do I create a private channel", everything)[0]?.id, "team-messages-channel");
  assert.equal(findHelpArticles("send a direct message to a colleague", everything)[0]?.id, "team-messages-dm");
  assert.equal(findHelpArticles("mention someone in a message", stockManager)[0]?.id, "team-messages-mentions");
});

test("new module articles follow the module's access", () => {
  assert.equal(findHelpArticles("schedule a linkedin post", salesperson).some((a) => a.id === "social-post"), false);
  assert.equal(findHelpArticles("connect fathom", stockManager).some((a) => a.id === "connect-fathom"), false);
  assert.equal(findHelpArticles("find leads with lead hunter", stockManager)[0]?.id, "lead-hunter-b2b");
  assert.equal(resolveHelpTarget("social-create", salesperson), null);
  assert.equal(resolveHelpTarget("social-create", everything)?.route, "/social");
  assert.equal(resolveHelpTarget("messages-new-channel", stockManager)?.route, "/messages");
  assert.equal(resolveHelpTarget("messages-new-channel", { ...everything, messages: false }), null);
});

test("articles are filtered by role", () => {
  assert.equal(findHelpArticles("add a new user", salesperson).some((a) => a.id === "add-user"), false);
  assert.equal(findHelpArticles("add a new user", everything)[0]?.id, "add-user");
  assert.equal(findHelpArticles("create a lead", stockManager).some((a) => a.id === "create-lead"), false);
  assert.equal(findHelpArticles("search for a company", stockManager)[0]?.id, "global-search");
});

test("show-me targets respect the role", () => {
  assert.equal(resolveHelpTarget("settings-users", salesperson), null);
  assert.equal(resolveHelpTarget("settings-users", everything)?.route, "/settings");
  assert.equal(resolveHelpTarget("leads-new", stockManager), null);
  assert.equal(resolveHelpTarget("not-a-target", everything), null);
});

test("every article target is a known target", () => {
  const ids = new Set(HELP_TARGETS.map((target) => target.id));
  for (const article of HELP_ARTICLES) {
    if (article.target) assert.ok(ids.has(article.target), `${article.id} → ${article.target}`);
  }
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

test("every show-me target exists on a real element in the app", () => {
  const source = sourceFiles("src").map((file) => readFileSync(file, "utf8")).join("\n");
  for (const target of HELP_TARGETS) {
    const literal = source.includes(`data-assistant-target="${target.id}"`);
    // Settings nav items are generated as settings-<section key>.
    const settingsSection = target.id.startsWith("settings-") && source.includes("data-assistant-target={section.key");
    assert.ok(literal || settingsSection, `no element is marked data-assistant-target="${target.id}"`);
  }
});
