// Smoke test: signs in with the bootstrap admin credentials from .env.local and runs one
// authenticated query, so sign-in can be verified without a browser. Prints no secrets.
//   node ./scripts/check-sign-in.mjs
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";
import { getRequiredEnv } from "./_env.mjs";
import { loadAdminScriptContext } from "./_convex_admin.mjs";

const { env } = loadAdminScriptContext();
const url = getRequiredEnv(env, ["VITE_CONVEX_URL"]);
const client = new ConvexHttpClient(url, { logger: false });

try {
  const result = await client.action(api.auth.signIn, {
    provider: "credentials",
    params: {
      username: getRequiredEnv(env, ["ADMIN_BOOTSTRAP_USERNAME"]),
      password: getRequiredEnv(env, ["ADMIN_BOOTSTRAP_PASSWORD"]),
    },
  });
  const token = result?.tokens?.token;
  console.log(`signIn: ${token ? "token issued" : `no token (${JSON.stringify(Object.keys(result ?? {}))})`}`);
  if (!token) process.exit(1);
  client.setAuth(token);
  const viewer = await client.query(api.adminAuth.viewer, {});
  console.log(`authenticated query: ${viewer ? `OK (profile ${viewer.profileKey ?? "?"})` : "returned null"}`);
  const overview = await client.query(api.dashboard.getOverview, {});
  console.log(`dashboard overview: ${overview ? "OK" : "returned null"}`);
} catch (error) {
  console.log(`FAILED: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  process.exit(1);
}
