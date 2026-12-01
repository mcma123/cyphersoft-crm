/**
 * Sample (demo) records are only written when the deployment opts in with SEED_DEMO_DATA=true, so a
 * customer's new workspace starts empty instead of filling up with fictional organizations, deals,
 * products and quotes. Use it on a demo or staging deployment.
 */
export function isDemoSeedEnabled() {
  return process.env.SEED_DEMO_DATA?.trim().toLowerCase() === "true";
}
