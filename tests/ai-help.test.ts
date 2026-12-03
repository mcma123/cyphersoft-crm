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
  admin: true,
};
const salesperson: HelpAccess = { ...everything, admin: false };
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
  admin: false,
};

test("questions find the right article", () => {
  assert.equal(findHelpArticles("how do I create a lead", everything)[0]?.id, "create-lead");
  assert.equal(findHelpArticles("connect my google calendar", everything)[0]?.id, "connect-google");
  assert.equal(findHelpArticles("import leads from excel", everything)[0]?.id, "import-leads");
  assert.equal(findHelpArticles("change my password", everything)[0]?.id, "change-password");
  assert.deepEqual(findHelpArticles("xyzzy plugh", everything), []);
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
