import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";
import { getRequiredEnv } from "./_env.mjs";
import { loadAdminScriptContext, runConvexFunction } from "./_convex_admin.mjs";

const criticalAdminFiles = [
  "src/routes/admin.tsx",
  "src/routes/settings.tsx",
  "src/routes/audit-logs.tsx",
  "src/routes/login.tsx",
  "src/routes/admin-login.tsx",
  "src/lib/use-session.ts",
  "src/features/admin/ui/admin-dashboard-page.tsx",
];

function assertNoLegacyAdminImports(projectRoot) {
  for (const relativePath of criticalAdminFiles) {
    const absolutePath = path.join(projectRoot, relativePath);
    const content = readFileSync(absolutePath, "utf8");
    assert.equal(
      content.includes("auth-store"),
      false,
      `${relativePath} still references auth-store.ts`,
    );
  }
}

async function main() {
  const { env, projectRoot } = loadAdminScriptContext();
  const deploymentUrl = getRequiredEnv(env, [
    "CONVEX_SELF_HOSTED_URL",
    "VITE_CONVEX_URL",
    "NEXT_PUBLIC_DEPLOYMENT_URL",
  ]);
  const adminUsername = env.ADMIN_TEST_ADMIN_USERNAME ?? "barry";
  const adminPassword = env.ADMIN_TEST_ADMIN_PASSWORD ?? "password";
  const memberUsername = env.ADMIN_TEST_MEMBER_USERNAME ?? "andrew";
  const memberPassword = env.ADMIN_TEST_MEMBER_PASSWORD ?? "password";

  const adminClient = new ConvexHttpClient(deploymentUrl, {
    logger: false,
    skipConvexDeploymentUrlCheck: true,
  });
  const adminSignIn = await adminClient.action(api.auth.signIn, {
    provider: "credentials",
    params: {
      username: adminUsername,
      password: adminPassword,
      requestedPortal: "admin",
    },
  });

  assert.ok(adminSignIn.tokens?.token, "Admin sign-in did not return an auth token.");
  adminClient.setAuth(adminSignIn.tokens.token);
  const adminUser = await adminClient.query(api.adminAuth.viewer, {});
  assert.ok(adminUser, `Admin test user "${adminUsername}" could not load viewer state.`);

  assertNoLegacyAdminImports(projectRoot);

  const usersBefore = await adminClient.query(api.adminUsers.listUsers, {});
  assert.ok(Array.isArray(usersBefore) && usersBefore.length > 0, "Expected admin users to exist.");

  const dashboard = await adminClient.query(api.adminDashboard.getDashboardOverview, {});
  assert.ok(Array.isArray(dashboard.perUserWorkload), "Dashboard workload was not returned.");
  assert.ok(Array.isArray(dashboard.recentActivity), "Dashboard recent activity was not returned.");

  const workspaceSettings = await adminClient.query(api.adminSettings.getWorkspaceSettings, {});
  assert.equal(typeof workspaceSettings.companyName, "string");

  const securitySettings = await adminClient.query(api.adminSettings.getSecuritySettings, {});
  assert.equal(typeof securitySettings.autoSignOutMinutes, "number");

  const tempUsername = `phase10-${Date.now()}`;
  let createdUserId = null;
  let deletedUserIdForAuthorizationCheck = null;

  try {
    const created = await adminClient.action(api.adminUsers.createUser, {
      fullName: "Phase Ten Test User",
      username: tempUsername,
      password: "phase10-password",
      profileKey: "sales_only",
    });
    createdUserId = created.id;
    assert.equal(created.username, tempUsername);

    const updated = await adminClient.mutation(api.adminUsers.updateUserProfile, {
      userId: created.id,
      profileKey: "sales_manager",
    });
    assert.equal(updated.profileKey, "sales_manager");

    const renamed = await adminClient.mutation(api.adminUsers.updateUserDisplayName, {
      userId: created.id,
      fullName: "Phase Ten Renamed User",
    });
    assert.equal(renamed.fullName, "Phase Ten Renamed User");
    assert.equal(renamed.initials, "PT");

    const deactivated = await adminClient.action(api.adminUsers.deactivateUser, {
      userId: created.id,
    });
    assert.equal(deactivated.status, "disabled");

    const auditPage = await adminClient.query(api.adminAudit.listAuditEvents, {
      page: 1,
      pageSize: 50,
    });

    assert.ok(
      auditPage.availableEventTypes.includes("user.created") &&
        auditPage.availableEventTypes.includes("user.profile_changed") &&
        auditPage.availableEventTypes.includes("user.disabled"),
      "Canonical audit event types were not exposed.",
    );

    const createdEvent = auditPage.items.find(
      (event) => event.aggregateId === created.id && event.eventType === "user.created",
    );
    const profileChangedEvent = auditPage.items.find(
      (event) =>
        event.aggregateId === created.id &&
        event.eventType === "user.profile_changed" &&
        event.data?.nextFullName === "Phase Ten Renamed User",
    );
    const disabledEvent = auditPage.items.find(
      (event) => event.aggregateId === created.id && event.eventType === "user.disabled",
    );

    assert.ok(createdEvent, "Expected user.created audit event for the smoke-test user.");
    assert.ok(
      profileChangedEvent,
      "Expected user.profile_changed audit event for the smoke-test user.",
    );
    assert.ok(disabledEvent, "Expected user.disabled audit event for the smoke-test user.");

    const deleted = await adminClient.action(api.adminUsers.deleteUser, { userId: created.id });
    assert.equal(deleted.username, tempUsername);
    deletedUserIdForAuthorizationCheck = created.id;
    createdUserId = null;

    const usersAfterDeletion = await adminClient.query(api.adminUsers.listUsers, {});
    assert.equal(
      usersAfterDeletion.some((user) => user.id === created.id),
      false,
      "Permanently deleted user still appeared in user management.",
    );

    const recreated = await adminClient.action(api.adminUsers.createUser, {
      fullName: "Recreated Phase Ten Test User",
      username: tempUsername,
      password: "phase10-password",
      profileKey: "sales_only",
    });
    createdUserId = recreated.id;
    assert.equal(recreated.username, tempUsername, "Deleted username was not reusable.");

    await adminClient.action(api.adminUsers.deactivateUser, { userId: recreated.id });
    await adminClient.action(api.adminUsers.deleteUser, { userId: recreated.id });
    createdUserId = null;

    const deletionAuditPage = await adminClient.query(api.adminAudit.listAuditEvents, {
      page: 1,
      pageSize: 50,
    });
    assert.ok(
      deletionAuditPage.items.some(
        (event) => event.aggregateId === created.id && event.eventType === "user.deleted",
      ),
      "Expected user.deleted audit event for the smoke-test user.",
    );
  } finally {
    if (createdUserId) {
      try {
        await adminClient.action(api.adminUsers.deactivateUser, { userId: createdUserId });
        await adminClient.action(api.adminUsers.deleteUser, { userId: createdUserId });
      } catch {
        // Ignore cleanup failures after preserving the main smoke-test result.
      }
    }
  }

  const memberClient = new ConvexHttpClient(deploymentUrl, {
    logger: false,
    skipConvexDeploymentUrlCheck: true,
  });
  const memberSignIn = await memberClient.action(api.auth.signIn, {
    provider: "credentials",
    params: {
      username: memberUsername,
      password: memberPassword,
      requestedPortal: "team",
    },
  });
  assert.ok(memberSignIn.tokens?.token, "Member sign-in did not return an auth token.");
  memberClient.setAuth(memberSignIn.tokens.token);
  await assert.rejects(
    () => memberClient.query(api.adminUsers.listUsers, {}),
    /Administrator access is required|This account is not active|Not authenticated/,
  );
  assert.ok(deletedUserIdForAuthorizationCheck, "Expected a deleted user ID for authorization.");
  await assert.rejects(
    () =>
      memberClient.mutation(api.adminUsers.updateUserDisplayName, {
        userId: deletedUserIdForAuthorizationCheck,
        fullName: "Unauthorized Rename",
      }),
    /Administrator access is required|This account is not active|Not authenticated/,
  );

  const exportSnapshot = await adminClient.query(api.adminOps.exportAdminSnapshot, {});
  assert.equal(typeof exportSnapshot.generatedAt, "string");
  assert.ok(exportSnapshot.counts.users >= 1, "Admin export snapshot returned no users.");

  const cliBackupProbe = runConvexFunction("adminAuth:countUsers", {});
  assert.ok(typeof cliBackupProbe === "number" && cliBackupProbe >= 1);

  console.log(`Admin backend smoke test passed as ${adminUser.username}.`);
}

await main();
