import { mkdirSync } from "node:fs";
import path from "node:path";
import { loadAdminScriptContext, runConvexExport } from "./_convex_admin.mjs";

function main() {
  const { env, projectRoot } = loadAdminScriptContext();
  const outputDir = path.join(projectRoot, env.ORGANIZATION_MANAGEMENT_BACKUP_OUTPUT_DIR ?? "backups");
  mkdirSync(outputDir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outputPath = path.join(outputDir, `organization-management-backup-${timestamp}.zip`);

  runConvexExport(outputPath);
  console.log(outputPath);
}

main();
