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
  // Production: create one administrator from these variables. Without them the backend only
  // creates the shared-password demo users when the deployment has SEED_DEMO_DATA=true.
  const adminPassword = env.ADMIN_BOOTSTRAP_PASSWORD;
  const admin = adminPassword
    ? {
        username: getRequiredEnv(env, ["ADMIN_BOOTSTRAP_USERNAME"]),
        fullName: getRequiredEnv(env, ["ADMIN_BOOTSTRAP_FULL_NAME"]),
        password: adminPassword,
      }
    : undefined;
  const client = new ConvexHttpClient(deploymentUrl, {
    logger: false,
    skipConvexDeploymentUrlCheck: true,
  });

  client
    .action(api.adminAuth.bootstrapDemoAuth, {
      bootstrapSecret,
      ...(admin ? { admin } : {}),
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
