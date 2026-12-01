import assert from "node:assert/strict";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";
import { getRequiredEnv } from "./_env.mjs";
import { loadAdminScriptContext } from "./_convex_admin.mjs";

const { env } = loadAdminScriptContext();
const deploymentUrl = getRequiredEnv(env, [
  "CONVEX_SELF_HOSTED_URL",
  "VITE_CONVEX_URL",
  "NEXT_PUBLIC_DEPLOYMENT_URL",
]);
const client = new ConvexHttpClient(deploymentUrl, {
  logger: false,
  skipConvexDeploymentUrlCheck: true,
});
const signIn = await client.action(api.auth.signIn, {
  provider: "credentials",
  params: {
    username: env.ADMIN_TEST_ADMIN_USERNAME ?? "barry",
    password: env.ADMIN_TEST_ADMIN_PASSWORD ?? "password",
    requestedPortal: "admin",
  },
});
assert.ok(signIn.tokens?.token, "Administrator sign-in did not return an auth token.");
client.setAuth(signIn.tokens.token);

const before = await client.query(api.forecast.getMigrationReport, {});
const result = await client.mutation(api.forecast.backfillProbabilities, {});
let valueCursor = null;
let valueChanged = 0;
let valueScanned = 0;
let valueSkipped = 0;
let valueDone = false;
while (!valueDone) {
  const page = await client.mutation(api.forecast.backfillLeadOpportunityValues, {
    cursor: valueCursor,
    limit: 100,
  });
  valueChanged += page.changed;
  valueScanned += page.scanned;
  valueSkipped += page.skipped;
  valueCursor = page.continueCursor;
  valueDone = page.isDone;
}
const after = await client.query(api.forecast.getMigrationReport, {});
assert.equal(after.invalid, 0, "Forecast backfill left invalid probabilities.");
assert.equal(after.changedIfRun, 0, "Forecast backfill is not idempotent.");
assert.equal(after.leadValueMismatches, 0, "Forecast backfill left Lead/Deal value mismatches.");

console.log(
  JSON.stringify(
    {
      before,
      probabilityResult: result,
      valueResult: { scanned: valueScanned, changed: valueChanged, skipped: valueSkipped },
      after,
    },
    null,
    2,
  ),
);
