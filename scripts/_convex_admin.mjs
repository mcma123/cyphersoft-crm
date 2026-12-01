import { spawnSync } from "node:child_process";
import { getProjectRoot, loadProjectEnv } from "./_env.mjs";

function quoteForPowerShell(value) {
  return `'${value.replace(/'/g, "''")}'`;
}

function shouldQuotePowerShellArg(arg) {
  return (
    arg.startsWith("{") ||
    arg.startsWith("[") ||
    /\s/.test(arg)
  );
}

function parseConvexOutput(raw) {
  const output = raw.trim();
  if (!output) {
    return null;
  }
  return JSON.parse(output);
}

function runConvex(args) {
  const result =
    process.platform === "win32"
      ? spawnSync(
          "powershell.exe",
          [
            "-Command",
            ["&", "npx", "convex", ...args]
              .map((arg) =>
                shouldQuotePowerShellArg(arg) ? quoteForPowerShell(arg) : arg,
              )
              .join(" "),
          ],
          {
            cwd: getProjectRoot(),
            encoding: "utf8",
          },
        )
      : spawnSync("npx", ["convex", ...args], {
          cwd: getProjectRoot(),
          encoding: "utf8",
        });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(
      [
        "Convex CLI command failed.",
        `args: ${JSON.stringify(args)}`,
        `stdout: ${(result.stdout || "").trim()}`,
        `stderr: ${(result.stderr || "").trim()}`,
      ].join("\n"),
    );
  }

  return result.stdout;
}

export function runConvexFunction(functionName, args = {}, options = {}) {
  const commandArgs = [
    "run",
    functionName,
    JSON.stringify(args),
    "--typecheck",
    "disable",
  ];

  if (options.identity) {
    commandArgs.push("--identity", JSON.stringify(options.identity));
  }

  return parseConvexOutput(runConvex(commandArgs));
}

export function runConvexInlineQuery(query) {
  return parseConvexOutput(
    runConvex(["run", "--inline-query", query, "--typecheck", "disable"]),
  );
}

export function runConvexExport(exportPath) {
  runConvex(["export", "--path", exportPath]);
}

export function readConvexTable(table, limit = 200) {
  return parseConvexOutput(
    runConvex(["data", table, "--format", "json", "--limit", String(limit)]),
  );
}

export function loadAdminScriptContext() {
  return {
    env: loadProjectEnv(),
    projectRoot: getProjectRoot(),
  };
}

export function resolveUserByUsername(username) {
  const normalizedUsername = username.trim().toLowerCase();
  const users = readConvexTable("users");
  return users.find((user) => user.username === normalizedUsername) ?? null;
}
