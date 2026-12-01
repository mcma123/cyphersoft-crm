import assert from "node:assert/strict";
import test from "node:test";
import {
  formatReminderTime,
  formatTaskDue,
  formatTaskReminder,
  isTaskReminderPreset,
  isValidDueTime,
  reminderInstant,
  taskReminderDue,
  taskReminderEmail,
  taskReminderEmailDue,
  taskReminderSourceRef,
} from "../convex/taskSchedule.lib.ts";

const zone = "Africa/Johannesburg";
// 14:30 in Johannesburg (UTC+2) on 2 Nov 2026.
const dueAt = Date.parse("2026-11-02T14:30:00+02:00");

test("due times are 24-hour HH:mm and reminders come from the preset list", () => {
  assert.equal(isValidDueTime("14:30"), true);
  assert.equal(isValidDueTime("09:05"), true);
  assert.equal(isValidDueTime("24:00"), false);
  assert.equal(isValidDueTime("9:30"), false);
  assert.equal(isTaskReminderPreset(5), true);
  assert.equal(isTaskReminderPreset(1440), true);
  assert.equal(isTaskReminderPreset(7), false);
});

test("a 5-minute reminder fires five minutes before the due time", () => {
  assert.equal(reminderInstant(dueAt, 5), "2026-11-02T12:25:00.000Z");
  assert.equal(reminderInstant(dueAt, 0), "2026-11-02T12:30:00.000Z");
  assert.equal(reminderInstant(dueAt, 1440), "2026-11-01T12:30:00.000Z");
});

test("a reminder is due from its time for two hours on open tasks only", () => {
  const reminderAt = reminderInstant(dueAt, 5);
  const at = Date.parse(reminderAt);
  const task = { reminderAt, status: "To Do" };
  assert.equal(taskReminderDue(task, at - 1), false);
  assert.equal(taskReminderDue(task, at), true);
  assert.equal(taskReminderDue(task, at + 2 * 60 * 60 * 1000 - 1), true);
  assert.equal(taskReminderDue(task, at + 2 * 60 * 60 * 1000), false);
  assert.equal(taskReminderDue({ ...task, status: "Done" }, at), false);
  assert.equal(taskReminderDue({ ...task, archivedAt: "2026-11-02T10:00:00Z" }, at), false);
  assert.equal(taskReminderDue({ reminderAt: "", status: "To Do" }, at), false);
});

test("the email goes once per reminder instant", () => {
  const reminderAt = reminderInstant(dueAt, 5);
  const at = Date.parse(reminderAt);
  assert.equal(taskReminderEmailDue({ reminderAt, status: "To Do" }, at), true);
  assert.equal(taskReminderEmailDue({ reminderAt, status: "To Do", reminderEmailSentFor: reminderAt }, at), false);
  // A changed reminder is emailed again.
  assert.equal(
    taskReminderEmailDue({ reminderAt, status: "To Do", reminderEmailSentFor: "2026-11-01T08:00:00.000Z" }, at),
    true,
  );
  assert.equal(taskReminderSourceRef("task1", reminderAt), `task_reminder:task1:${at}`);
});

test("due and reminder labels use the workspace time zone", () => {
  assert.equal(formatTaskDue("2026-11-02", "14:30"), "02 Nov 2026, 14:30");
  assert.equal(formatTaskDue("2026-11-02"), "02 Nov 2026");
  assert.equal(formatTaskDue(""), "");
  assert.equal(formatReminderTime(reminderInstant(dueAt, 5), zone, "2026-11-02"), "14:25");
  assert.equal(
    formatTaskReminder({ reminderAt: reminderInstant(dueAt, 5), reminderMinutesBefore: 5, dueDate: "2026-11-02" }, zone),
    "5 min before · 14:25",
  );
  assert.match(formatTaskReminder({ reminderAt: reminderInstant(dueAt, 1440), reminderMinutesBefore: 1440, dueDate: "2026-11-02" }, zone), /^1 day before · 01 Nov 2026/);
});

test("the reminder email names the task, contact and due time", () => {
  const email = taskReminderEmail({
    recipientName: "Tubs Mokoena",
    type: "Call",
    title: "Call back",
    contactName: "Mizo Melezwa Ntamnani",
    relatedLabel: "Mizo Melezwa Ntamnani",
    due: "2 Nov 2026, 14:30",
    taskUrl: "https://crm.example.com/tasks?task=t1",
  });
  assert.equal(email.subject, "Reminder: Call back · Mizo Melezwa Ntamnani at 2 Nov 2026, 14:30");
  assert.match(email.text, /^Hi Tubs,/);
  assert.match(email.text, /Due: 2 Nov 2026, 14:30/);
  assert.match(email.text, /Open the task: https:\/\/crm\.example\.com\/tasks\?task=t1/);
  assert.match(email.html, /href="https:\/\/crm\.example\.com\/tasks\?task=t1"/);
});
