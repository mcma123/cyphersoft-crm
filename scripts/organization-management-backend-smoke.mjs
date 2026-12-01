import assert from "node:assert/strict";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";
import { getRequiredEnv } from "./_env.mjs";
import { loadAdminScriptContext } from "./_convex_admin.mjs";

function createClient(deploymentUrl) {
  return new ConvexHttpClient(deploymentUrl, {
    logger: false,
    skipConvexDeploymentUrlCheck: true,
  });
}

async function signIn(client, username, password, requestedPortal) {
  const result = await client.action(api.auth.signIn, {
    provider: "credentials",
    params: { username, password, requestedPortal },
  });
  assert.ok(result.tokens?.token, `Sign-in failed for ${username}.`);
  client.setAuth(result.tokens.token);
}

async function expectPermissionDenied(operation, label) {
  await assert.rejects(
    operation,
    /do not have permission|Administrator access is required|Not authenticated|This account is not active/,
    label,
  );
}

async function main() {
  const { env } = loadAdminScriptContext();
  const deploymentUrl = getRequiredEnv(env, [
    "CONVEX_SELF_HOSTED_URL",
    "VITE_CONVEX_URL",
    "NEXT_PUBLIC_DEPLOYMENT_URL",
  ]);
  const adminUsername = env.ORGANIZATION_MANAGEMENT_TEST_ADMIN_USERNAME ?? env.ADMIN_TEST_ADMIN_USERNAME ?? "barry";
  const adminPassword = env.ORGANIZATION_MANAGEMENT_TEST_ADMIN_PASSWORD ?? env.ADMIN_TEST_ADMIN_PASSWORD ?? "password";
  const memberUsername = env.ORGANIZATION_MANAGEMENT_TEST_MEMBER_USERNAME ?? env.ADMIN_TEST_MEMBER_USERNAME ?? "andrew";
  const memberPassword = env.ORGANIZATION_MANAGEMENT_TEST_MEMBER_PASSWORD ?? env.ADMIN_TEST_MEMBER_PASSWORD ?? "password";
  const unique = Date.now();

  const artifactIds = {
    organizationIds: [],
    contactIds: [],
    decisionProcessIds: [],
    taskIds: [],
    demoIds: [],
    calendarEventIds: [],
    leadIds: [],
    dealIds: [],
  };

  const adminClient = createClient(deploymentUrl);
  await signIn(adminClient, adminUsername, adminPassword, "admin");
  const adminViewer = await adminClient.query(api.adminAuth.viewer, {});
  assert.ok(adminViewer, "Admin viewer state did not load.");

  const memberClient = createClient(deploymentUrl);
  await signIn(memberClient, memberUsername, memberPassword, "team");
  const memberViewer = await memberClient.query(api.adminAuth.viewer, {});
  assert.ok(memberViewer, "Member viewer state did not load.");

  const limitedUsername = `phase10-organization-limited-${unique}`;
  const limitedPassword = "phase10-password";
  let limitedUserId = null;
  let limitedClient = null;

  try {
    const createdLimited = await adminClient.action(api.adminUsers.createUser, {
      fullName: `Phase 10 Organization Limited ${unique}`,
      username: limitedUsername,
      password: limitedPassword,
      profileKey: "product_stock_manager",
    });
    limitedUserId = createdLimited.id;

    limitedClient = createClient(deploymentUrl);
    await signIn(limitedClient, limitedUsername, limitedPassword, "team");

    await adminClient.mutation(api.organizations.ensureSeedData, {});

    const seededOrganizations = await adminClient.query(api.organizations.listOrganizations, {});
    assert.ok(seededOrganizations.organizations.length > 0, "Expected seeded organizations to exist.");

    const organizationName = `Phase 10 Academy ${unique}`;
    const createdOrganization = await adminClient.mutation(api.organizations.createOrganization, {
      name: organizationName,
      type: "Private",
      status: "Prospect",
      location: "Johannesburg",
      region: "Gauteng",
      website: "https://phase10-academy.example",
      phone: "+27 11 555 0100",
      email: "hello@phase10-academy.example",
      sizeLabel: "800-1200 learners",
      learnerCount: 960,
      gradeBands: ["Grade 8", "Grade 9"],
      currentSolutions: ["Sheets", "Manual follow-ups"],
      ownerName: memberViewer.fullName,
      notes: "Phase 10 smoke organization",
      lastContactAt: "2026-07-15",
      nextFollowUpAt: "2026-07-22",
    });
    const organizationId = createdOrganization.organization.id;
    artifactIds.organizationIds.push(organizationId);
    assert.equal(createdOrganization.organization.name, organizationName);
    assert.equal(createdOrganization.organization.status, "Prospect");

    const updatedOrganization = await adminClient.mutation(api.organizations.updateOrganization, {
      organizationId,
      name: `${organizationName} Updated`,
      type: "Private",
      status: "Engaged",
      location: "Johannesburg North",
      region: "Gauteng",
      website: "https://phase10-academy.example/updated",
      phone: "+27 11 555 0101",
      email: "team@phase10-academy.example",
      sizeLabel: "800-1200 learners",
      learnerCount: 975,
      gradeBands: ["Grade 8", "Grade 9", "Grade 10"],
      currentSolutions: ["CRM", "Manual follow-ups"],
      ownerName: adminViewer.fullName,
      notes: "Updated by smoke test",
      lastContactAt: "2026-07-16",
      nextFollowUpAt: "2026-07-23",
    });
    assert.equal(updatedOrganization.organization.status, "Engaged");
    assert.equal(updatedOrganization.organization.ownerName, adminViewer.fullName);

    const organizationDetail = await adminClient.query(api.organizations.getOrganizationDetail, { organizationId });
    assert.equal(organizationDetail.organization.name, `${organizationName} Updated`);

    const primaryContact = await adminClient.mutation(api.contacts.createContact, {
      fullName: `Primary Contact ${unique}`,
      position: "Principal",
      department: "Leadership",
      email: `primary-${unique}@phase10-academy.example`,
      phone: "+27 11 555 0200",
      whatsapp: "+27 82 555 0200",
      preferredCommunicationMethod: "Email",
      relationshipStrength: "Warm",
      organizationId,
      ownerName: adminViewer.fullName,
      decisionRole: "Final decision maker",
      influenceLevel: "Critical",
      isPrimaryForOrganization: true,
      notes: "Primary smoke contact",
    });
    artifactIds.contactIds.push(primaryContact.contactId);

    const secondaryPrimary = await adminClient.mutation(api.contacts.createContact, {
      fullName: `Second Primary ${unique}`,
      position: "Deputy Principal",
      department: "Leadership",
      email: `secondary-${unique}@phase10-academy.example`,
      phone: "+27 11 555 0201",
      whatsapp: "+27 82 555 0201",
      preferredCommunicationMethod: "Phone",
      relationshipStrength: "Champion",
      organizationId,
      ownerName: adminViewer.fullName,
      decisionRole: "Influencer",
      influenceLevel: "High",
      isPrimaryForOrganization: true,
      notes: "Replacement primary smoke contact",
    });
    artifactIds.contactIds.push(secondaryPrimary.contactId);

    const organizationContacts = await adminClient.query(api.contacts.listOrganizationContacts, { organizationId });
    const firstContact = organizationContacts.contacts.find((contact) => contact.id === primaryContact.contactId);
    const secondContact = organizationContacts.contacts.find((contact) => contact.id === secondaryPrimary.contactId);
    assert.equal(firstContact?.isPrimaryForOrganization, false, "First primary contact should be demoted.");
    assert.equal(secondContact?.isPrimaryForOrganization, true, "Second primary contact should stay primary.");

    const decisionProcess = await adminClient.mutation(api.contacts.upsertOrganizationDecisionProcess, {
      organizationId,
      initiator: "Principal",
      evaluator: "Academic committee",
      budgetOwner: "Bursar",
      signOff: "Organization board",
      influencer: "IT coordinator",
      process: "Pilot, review, procurement, board sign-off",
      expectedDecisionAt: "2026-08-01",
      risks: "Budget timing",
    });
    artifactIds.decisionProcessIds.push(decisionProcess.decisionProcessId);

    const storedProcess = await adminClient.query(api.contacts.getOrganizationDecisionProcess, { organizationId });
    assert.equal(storedProcess?.expectedDecisionAt, "2026-08-01");
    const organogram = await adminClient.query(api.contacts.getOrganogram, { organizationId });
    assert.ok(organogram.buckets.length > 0, "Expected organogram buckets.");

    const createdLead = await adminClient.mutation(api.leads.createLead, {
      name: `Lead Owner ${unique}`,
      company: `${organizationName} Updated`,
      email: `lead-${unique}@phase10-academy.example`,
      phone: "+27 11 555 0300",
      organizationId,
      source: "Smoke Test",
      status: "Qualified",
      ownerName: memberViewer.fullName,
      value: 550000,
      score: 82,
      note: "Created by smoke test",
    });
    artifactIds.leadIds.push(createdLead.id);

    const qualifiedLeads = await adminClient.query(api.leads.listQualifiedLeads, {
      organizationId,
      ownerName: memberViewer.fullName,
      converted: false,
    });
    const qualifiedLead = qualifiedLeads.qualifiedLeads.find((lead) => lead.id === createdLead.id);
    assert.ok(qualifiedLead, "Expected created lead in qualified leads.");
    assert.equal(qualifiedLead.scoreBand, "80-89");

    const convertedDeal = await adminClient.mutation(api.deals.convertLeadToDeal, {
      leadId: createdLead.id,
    });
    artifactIds.dealIds.push(convertedDeal.id);
    assert.equal(convertedDeal.alreadyConverted, false);

    const dealsOverview = await adminClient.query(api.deals.getOverview, {});
    const createdDeal = dealsOverview.deals.find((deal) => deal.id === convertedDeal.id);
    assert.ok(createdDeal, "Expected converted deal in deals overview.");
    assert.equal(createdDeal.organizationId, organizationId, "Converted deal lost organization linkage.");

    const createdTask = await adminClient.mutation(api.tasks.createTask, {
      title: `Phase 10 Task ${unique}`,
      description: "Recurring smoke-test task",
      type: "Call",
      status: "To Do",
      priority: "High",
      dueDate: "2026-07-20",
      reminderAt: "2026-07-20T09:00:00.000Z",
      ownerName: memberViewer.fullName,
      linkedEntityType: "organization",
      linkedEntityId: organizationId,
      linkedEntityLabel: `${organizationName} Updated`,
      isRecurring: true,
      recurrenceRule: "weekly",
    });
    artifactIds.taskIds.push(createdTask.taskId);

    await adminClient.mutation(api.tasks.updateTask, {
      taskId: createdTask.taskId,
      title: `Phase 10 Task ${unique} Updated`,
      description: "Recurring smoke-test task updated",
      type: "Meeting",
      status: "In Progress",
      priority: "Urgent",
      dueDate: "2026-07-21",
      reminderAt: "2026-07-21T11:00:00.000Z",
      ownerName: adminViewer.fullName,
      linkedEntityType: "organization",
      linkedEntityId: organizationId,
      linkedEntityLabel: `${organizationName} Updated`,
      isRecurring: true,
      recurrenceRule: "weekly",
    });
    await adminClient.mutation(api.tasks.completeTask, { taskId: createdTask.taskId });

    const taskResults = await adminClient.query(api.tasks.listTasks, {
      scope: "all",
      search: `Phase 10 Task ${unique}`,
    });
    const storedTask = taskResults.tasks.find((task) => task.id === createdTask.taskId);
    assert.equal(storedTask?.status, "Done");
    assert.equal(storedTask?.recurrenceRule, "weekly");

    // Demos are booked for a Lead or Deal at the organization.
    const demoLead = await adminClient.mutation(api.leads.createLeadFromOrganization, {
      organizationId,
      firstName: "Smoke",
      lastName: `Demo ${unique}`,
      company: organizationName,
      email: `smoke.demo.${unique}@example.com`,
    });
    const demo = await adminClient.mutation(api.demos.scheduleDemo, {
      organizationId,
      sourceLeadId: demoLead.id,
      contactId: secondaryPrimary.contactId,
      salespersonName: memberViewer.fullName,
      scheduledDate: "2026-07-25",
      scheduledTime: "10:00",
      type: "Online",
      productLabel: "Cyphersoft CRM",
      attendeeLabels: ["Principal", "IT Coordinator"],
      notes: "Scheduled from smoke test",
    });
    artifactIds.demoIds.push(demo.demoId);

    await adminClient.mutation(api.demos.completeDemo, {
      demoId: demo.demoId,
      outcome: "Follow-up required",
      notes: "Demo completed during smoke test",
      nextAction: "Send pilot proposal",
      followUpDate: "2026-07-30",
    });

    const demos = await adminClient.query(api.demos.listDemos, { organizationId });
    const storedDemo = demos.demos.find((item) => item.id === demo.demoId);
    assert.equal(storedDemo?.status, "Completed");
    assert.equal(storedDemo?.outcome, "Follow-up required");

    const followUpTasks = await adminClient.query(api.tasks.listTasks, {
      scope: "all",
      search: `Follow up after demo: ${organizationName} Updated`,
    });
    const followUpTask = followUpTasks.tasks.find((task) => task.linkedEntityId === demo.demoId);
    assert.ok(followUpTask, "Expected follow-up task after demo completion.");
    artifactIds.taskIds.push(followUpTask.id);

    const calendarEvent = await adminClient.mutation(api.calendar.createCalendarEvent, {
      title: `Phase 10 Calendar Event ${unique}`,
      startAt: "2026-07-28T13:00:00.000Z",
      endAt: "2026-07-28T14:00:00.000Z",
      ownerName: adminViewer.fullName,
      attendeeLabel: "Organization leadership",
      sourceType: "meeting",
      sourceId: organizationId,
      locationMode: "Video",
      notes: "Standalone smoke meeting",
    });
    artifactIds.calendarEventIds.push(calendarEvent.calendarEventId);

    const calendar = await adminClient.query(api.calendar.listCalendarEvents, {
      ownerName: adminViewer.fullName,
      sourceType: "meeting",
    });
    assert.ok(
      calendar.events.some((event) => event.id === calendarEvent.calendarEventId),
      "Expected standalone calendar event.",
    );

    const archived = await adminClient.mutation(api.organizations.archiveOrganization, { organizationId });
    assert.equal(archived.organization.status, "Lost");

    const salesVisibleOrganizations = await memberClient.query(api.organizations.listOrganizations, {
      search: `${organizationName} Updated`,
    });
    assert.ok(salesVisibleOrganizations.organizations.some((organization) => organization.id === organizationId));

    const limitedOrganizations = await limitedClient.query(api.organizations.listOrganizations, {});
    assert.ok(Array.isArray(limitedOrganizations.organizations), "Restricted user should still view organizations.");
    await expectPermissionDenied(
      () => limitedClient.mutation(api.organizations.createOrganization, {
        name: `Forbidden Organization ${unique}`,
        type: "Public",
        status: "Prospect",
        location: "Pretoria",
        region: "Gauteng",
      }),
      "Restricted user should not create organizations.",
    );
    await expectPermissionDenied(
      () => limitedClient.query(api.contacts.listOrganizationContacts, { organizationId }),
      "Restricted user should not view organization contacts.",
    );
    await expectPermissionDenied(
      () => limitedClient.query(api.contacts.getOrganizationDecisionProcess, { organizationId }),
      "Restricted user should not view organogram decision processes.",
    );
    await expectPermissionDenied(
      () => limitedClient.query(api.contacts.listContacts, {}),
      "Restricted user should not view contacts.",
    );
    await expectPermissionDenied(
      () => limitedClient.query(api.leads.listQualifiedLeads, {}),
      "Restricted user should not view qualified leads.",
    );
    await expectPermissionDenied(
      () => limitedClient.query(api.tasks.listTasks, {}),
      "Restricted user should not view tasks.",
    );
    await expectPermissionDenied(
      () => limitedClient.query(api.demos.listDemos, {}),
      "Restricted user should not view demos.",
    );
    await expectPermissionDenied(
      () => limitedClient.query(api.calendar.listCalendarEvents, {}),
      "Restricted user should not view calendar.",
    );

    const snapshot = await adminClient.query(api.organizationManagementOps.exportOrganizationManagementSnapshot, {});
    assert.equal(typeof snapshot.generatedAt, "string");
    assert.ok(snapshot.counts.organizations >= 1, "Snapshot returned no organizations.");
    assert.ok(snapshot.counts.organizationLinkedLeads >= 1, "Snapshot returned no organization-linked leads.");

    console.log(`Organization management backend smoke test passed as ${adminViewer.username}.`);
  } finally {
    if (limitedUserId) {
      try {
        await adminClient.action(api.adminUsers.deactivateUser, { userId: limitedUserId });
      } catch {
        // Ignore cleanup failures if the account is already disabled.
      }
    }

    if (
      artifactIds.organizationIds.length > 0 ||
      artifactIds.contactIds.length > 0 ||
      artifactIds.decisionProcessIds.length > 0 ||
      artifactIds.taskIds.length > 0 ||
      artifactIds.demoIds.length > 0 ||
      artifactIds.calendarEventIds.length > 0 ||
      artifactIds.leadIds.length > 0 ||
      artifactIds.dealIds.length > 0
    ) {
      try {
        await adminClient.mutation(api.organizationManagementOps.purgeOrganizationManagementSmokeArtifacts, artifactIds);
      } catch {
        // Ignore cleanup failures so the smoke result is preserved.
      }
    }
  }
}

await main();
