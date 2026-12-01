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
  const adminUsername = env.SCHOOL_MANAGEMENT_TEST_ADMIN_USERNAME ?? env.ADMIN_TEST_ADMIN_USERNAME ?? "barry";
  const adminPassword = env.SCHOOL_MANAGEMENT_TEST_ADMIN_PASSWORD ?? env.ADMIN_TEST_ADMIN_PASSWORD ?? "password";
  const memberUsername = env.SCHOOL_MANAGEMENT_TEST_MEMBER_USERNAME ?? env.ADMIN_TEST_MEMBER_USERNAME ?? "andrew";
  const memberPassword = env.SCHOOL_MANAGEMENT_TEST_MEMBER_PASSWORD ?? env.ADMIN_TEST_MEMBER_PASSWORD ?? "password";
  const unique = Date.now();

  const artifactIds = {
    schoolIds: [],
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

  const limitedUsername = `phase10-school-limited-${unique}`;
  const limitedPassword = "phase10-password";
  let limitedUserId = null;
  let limitedClient = null;

  try {
    const createdLimited = await adminClient.action(api.adminUsers.createUser, {
      fullName: `Phase 10 School Limited ${unique}`,
      username: limitedUsername,
      password: limitedPassword,
      profileKey: "product_stock_manager",
    });
    limitedUserId = createdLimited.id;

    limitedClient = createClient(deploymentUrl);
    await signIn(limitedClient, limitedUsername, limitedPassword, "team");

    await adminClient.mutation(api.schools.ensureSeedData, {});

    const seededSchools = await adminClient.query(api.schools.listSchools, {});
    assert.ok(seededSchools.schools.length > 0, "Expected seeded schools to exist.");

    const schoolName = `Phase 10 Academy ${unique}`;
    const createdSchool = await adminClient.mutation(api.schools.createSchool, {
      name: schoolName,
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
      notes: "Phase 10 smoke school",
      lastContactAt: "2026-07-15",
      nextFollowUpAt: "2026-07-22",
    });
    const schoolId = createdSchool.school.id;
    artifactIds.schoolIds.push(schoolId);
    assert.equal(createdSchool.school.name, schoolName);
    assert.equal(createdSchool.school.status, "Prospect");

    const updatedSchool = await adminClient.mutation(api.schools.updateSchool, {
      schoolId,
      name: `${schoolName} Updated`,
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
    assert.equal(updatedSchool.school.status, "Engaged");
    assert.equal(updatedSchool.school.ownerName, adminViewer.fullName);

    const schoolDetail = await adminClient.query(api.schools.getSchoolDetail, { schoolId });
    assert.equal(schoolDetail.school.name, `${schoolName} Updated`);

    const primaryContact = await adminClient.mutation(api.contacts.createContact, {
      fullName: `Primary Contact ${unique}`,
      position: "Principal",
      department: "Leadership",
      email: `primary-${unique}@phase10-academy.example`,
      phone: "+27 11 555 0200",
      whatsapp: "+27 82 555 0200",
      preferredCommunicationMethod: "Email",
      relationshipStrength: "Warm",
      schoolId,
      ownerName: adminViewer.fullName,
      decisionRole: "Final decision maker",
      influenceLevel: "Critical",
      isPrimaryForSchool: true,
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
      schoolId,
      ownerName: adminViewer.fullName,
      decisionRole: "Influencer",
      influenceLevel: "High",
      isPrimaryForSchool: true,
      notes: "Replacement primary smoke contact",
    });
    artifactIds.contactIds.push(secondaryPrimary.contactId);

    const schoolContacts = await adminClient.query(api.contacts.listSchoolContacts, { schoolId });
    const firstContact = schoolContacts.contacts.find((contact) => contact.id === primaryContact.contactId);
    const secondContact = schoolContacts.contacts.find((contact) => contact.id === secondaryPrimary.contactId);
    assert.equal(firstContact?.isPrimaryForSchool, false, "First primary contact should be demoted.");
    assert.equal(secondContact?.isPrimaryForSchool, true, "Second primary contact should stay primary.");

    const decisionProcess = await adminClient.mutation(api.contacts.upsertSchoolDecisionProcess, {
      schoolId,
      initiator: "Principal",
      evaluator: "Academic committee",
      budgetOwner: "Bursar",
      signOff: "School board",
      influencer: "IT coordinator",
      process: "Pilot, review, procurement, board sign-off",
      expectedDecisionAt: "2026-08-01",
      risks: "Budget timing",
    });
    artifactIds.decisionProcessIds.push(decisionProcess.decisionProcessId);

    const storedProcess = await adminClient.query(api.contacts.getSchoolDecisionProcess, { schoolId });
    assert.equal(storedProcess?.expectedDecisionAt, "2026-08-01");
    const organogram = await adminClient.query(api.contacts.getOrganogram, { schoolId });
    assert.ok(organogram.buckets.length > 0, "Expected organogram buckets.");

    const createdLead = await adminClient.mutation(api.leads.createLead, {
      name: `Lead Owner ${unique}`,
      company: `${schoolName} Updated`,
      email: `lead-${unique}@phase10-academy.example`,
      phone: "+27 11 555 0300",
      schoolId,
      source: "Smoke Test",
      status: "Qualified",
      ownerName: memberViewer.fullName,
      value: 550000,
      score: 82,
      note: "Created by smoke test",
    });
    artifactIds.leadIds.push(createdLead.id);

    const qualifiedLeads = await adminClient.query(api.leads.listQualifiedLeads, {
      schoolId,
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
    assert.equal(createdDeal.schoolId, schoolId, "Converted deal lost school linkage.");

    const createdTask = await adminClient.mutation(api.tasks.createTask, {
      title: `Phase 10 Task ${unique}`,
      description: "Recurring smoke-test task",
      type: "Call",
      status: "To Do",
      priority: "High",
      dueDate: "2026-07-20",
      reminderAt: "2026-07-20T09:00:00.000Z",
      ownerName: memberViewer.fullName,
      linkedEntityType: "school",
      linkedEntityId: schoolId,
      linkedEntityLabel: `${schoolName} Updated`,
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
      linkedEntityType: "school",
      linkedEntityId: schoolId,
      linkedEntityLabel: `${schoolName} Updated`,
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

    // Demos are booked for a Lead or Deal at the school.
    const demoLead = await adminClient.mutation(api.leads.createLeadFromSchool, {
      schoolId,
      firstName: "Smoke",
      lastName: `Demo ${unique}`,
      company: schoolName,
      email: `smoke.demo.${unique}@example.com`,
    });
    const demo = await adminClient.mutation(api.demos.scheduleDemo, {
      schoolId,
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

    const demos = await adminClient.query(api.demos.listDemos, { schoolId });
    const storedDemo = demos.demos.find((item) => item.id === demo.demoId);
    assert.equal(storedDemo?.status, "Completed");
    assert.equal(storedDemo?.outcome, "Follow-up required");

    const followUpTasks = await adminClient.query(api.tasks.listTasks, {
      scope: "all",
      search: `Follow up after demo: ${schoolName} Updated`,
    });
    const followUpTask = followUpTasks.tasks.find((task) => task.linkedEntityId === demo.demoId);
    assert.ok(followUpTask, "Expected follow-up task after demo completion.");
    artifactIds.taskIds.push(followUpTask.id);

    const calendarEvent = await adminClient.mutation(api.calendar.createCalendarEvent, {
      title: `Phase 10 Calendar Event ${unique}`,
      startAt: "2026-07-28T13:00:00.000Z",
      endAt: "2026-07-28T14:00:00.000Z",
      ownerName: adminViewer.fullName,
      attendeeLabel: "School leadership",
      sourceType: "meeting",
      sourceId: schoolId,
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

    const archived = await adminClient.mutation(api.schools.archiveSchool, { schoolId });
    assert.equal(archived.school.status, "Lost");

    const salesVisibleSchools = await memberClient.query(api.schools.listSchools, {
      search: `${schoolName} Updated`,
    });
    assert.ok(salesVisibleSchools.schools.some((school) => school.id === schoolId));

    const limitedSchools = await limitedClient.query(api.schools.listSchools, {});
    assert.ok(Array.isArray(limitedSchools.schools), "Restricted user should still view schools.");
    await expectPermissionDenied(
      () => limitedClient.mutation(api.schools.createSchool, {
        name: `Forbidden School ${unique}`,
        type: "Public",
        status: "Prospect",
        location: "Pretoria",
        region: "Gauteng",
      }),
      "Restricted user should not create schools.",
    );
    await expectPermissionDenied(
      () => limitedClient.query(api.contacts.listSchoolContacts, { schoolId }),
      "Restricted user should not view school contacts.",
    );
    await expectPermissionDenied(
      () => limitedClient.query(api.contacts.getSchoolDecisionProcess, { schoolId }),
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

    const snapshot = await adminClient.query(api.schoolManagementOps.exportSchoolManagementSnapshot, {});
    assert.equal(typeof snapshot.generatedAt, "string");
    assert.ok(snapshot.counts.schools >= 1, "Snapshot returned no schools.");
    assert.ok(snapshot.counts.schoolLinkedLeads >= 1, "Snapshot returned no school-linked leads.");

    console.log(`School management backend smoke test passed as ${adminViewer.username}.`);
  } finally {
    if (limitedUserId) {
      try {
        await adminClient.action(api.adminUsers.deactivateUser, { userId: limitedUserId });
      } catch {
        // Ignore cleanup failures if the account is already disabled.
      }
    }

    if (
      artifactIds.schoolIds.length > 0 ||
      artifactIds.contactIds.length > 0 ||
      artifactIds.decisionProcessIds.length > 0 ||
      artifactIds.taskIds.length > 0 ||
      artifactIds.demoIds.length > 0 ||
      artifactIds.calendarEventIds.length > 0 ||
      artifactIds.leadIds.length > 0 ||
      artifactIds.dealIds.length > 0
    ) {
      try {
        await adminClient.mutation(api.schoolManagementOps.purgeSchoolManagementSmokeArtifacts, artifactIds);
      } catch {
        // Ignore cleanup failures so the smoke result is preserved.
      }
    }
  }
}

await main();
