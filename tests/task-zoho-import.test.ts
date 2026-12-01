import assert from "node:assert/strict";
import test from "node:test";
import { buildTaskImportKey } from "../convex/taskImport.lib.ts";
import {
  inferImportedTaskType,
  mapTaskImportRow,
  normalizeImportedTaskPriority,
  normalizeImportedTaskStatus,
  taskImportColumns,
} from "../src/features/tasks/application/task-spreadsheet.ts";

test("task import template contains only business fields", () => {
  assert.deepEqual(taskImportColumns, [
    "Subject",
    "Due Date",
    "Contact Name",
    "Related To",
    "Status",
    "Priority",
    "Reminder",
    "Repeat",
    "Closed Time",
    "Created Time",
    "Modified Time",
  ]);
  assert.equal(
    taskImportColumns.some((column) => /id$/i.test(column)),
    false,
  );
});

test("maps a raw Zoho task while ignoring Zoho identifiers", () => {
  const mapped = mapTaskImportRow({
    "Record Id": "zcrm_task_1",
    "Task Owner.id": "zcrm_user_1",
    "Task Owner": "Thabo Mokoena",
    Subject: "Follow up on email sent, send WA to Stephan",
    "Due Date": "2026-09-24",
    "Contact Name.id": "zcrm_contact_1",
    "Contact Name": "Stephan Smith",
    "Related To.id": "zcrm_account_1",
    "Related To": "St Peter's College",
    Status: "Waiting on someone else",
    Priority: "Highest",
    Reminder: "2026-09-24 10:30:00",
    Repeat: "FREQ=DAILY;INTERVAL=1;DTSTART=2026-09-24;UNTIL=-1",
    "Created Time": "2026-09-20 08:00:00",
    "Modified Time": "2026-09-21 09:00:00",
  });

  assert.deepEqual(mapped, {
    title: "Follow up on email sent, send WA to Stephan",
    description: undefined,
    type: "WhatsApp",
    status: "Waiting",
    priority: "Urgent",
    dueDate: "2026-09-24",
    reminderAt: "2026-09-24T10:30:00+02:00",
    contactName: "Stephan Smith",
    linkedEntityLabel: "St Peter's College",
    isRecurring: true,
    recurrenceRule: "FREQ=DAILY;INTERVAL=1;DTSTART=2026-09-24;UNTIL=-1",
    completedAt: undefined,
    sourceCreatedAt: "2026-09-20T08:00:00+02:00",
    sourceUpdatedAt: "2026-09-21T09:00:00+02:00",
  });
  assert.equal("recordId" in mapped, false);
  assert.equal("ownerName" in mapped, false);
});

test("normalizes Zoho statuses, priorities, and inferred task types", () => {
  assert.equal(normalizeImportedTaskStatus("Not Started"), "To Do");
  assert.equal(normalizeImportedTaskStatus("Completed"), "Done");
  assert.equal(normalizeImportedTaskPriority("Highest"), "Urgent");
  assert.equal(inferImportedTaskType("Call principal again"), "Call");
  assert.equal(inferImportedTaskType("Send proposal"), "Proposal");
});

test("task import deduplication does not depend on a Zoho record ID", () => {
  const task = {
    title: "Call again",
    dueDate: "2026-09-24",
    ownerName: "Thabo Mokoena",
    linkedEntityLabel: "St Peter's College",
    contactName: "Ritesh Hariram",
  };
  assert.equal(buildTaskImportKey(task), buildTaskImportKey({ ...task }));
  assert.notEqual(buildTaskImportKey(task), buildTaskImportKey({ ...task, dueDate: "2026-09-25" }));
});
