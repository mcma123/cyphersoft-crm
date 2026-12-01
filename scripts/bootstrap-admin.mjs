import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";
import { getRequiredEnv } from "./_env.mjs";
import { loadAdminScriptContext } from "./_convex_admin.mjs";

function main() {
  const { env } = loadAdminScriptContext();
  const deploymentUrl = getRequiredEnv(env, [
    "CONVEX_SELF_HOSTED_URL",
    "VITE_CONVEX_URL",
    "NEXT_PUBLIC_DEPLOYMENT_URL",
  ]);
  const bootstrapSecret = getRequiredEnv(env, ["ADMIN_BOOTSTRAP_SECRET"]);
  const client = new ConvexHttpClient(deploymentUrl, {
    logger: false,
    skipConvexDeploymentUrlCheck: true,
  });

  client
    .action(api.adminAuth.bootstrapDemoAuth, {
      bootstrapSecret,
    })
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

main();
