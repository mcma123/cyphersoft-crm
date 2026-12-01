import assert from "node:assert/strict";
import test from "node:test";
import {
  addToCalendarHtml,
  addToCalendarText,
  calendarLinks,
  googleCalendarUrl,
  outlookCalendarUrl,
  withCalendarLinks,
} from "../convex/addToCalendar.lib.ts";

const meeting = {
  title: "Howick High demo & Q&A",
  startAt: "2026-11-10T09:00:00.000Z",
  endAt: "2026-11-10T09:30:00.000Z",
  details: "Julie added you to this meeting.",
  location: "https://meet.google.com/abc-defg-hij",
};

test("Google Calendar link carries title, UTC dates, details and join link", () => {
  const url = new URL(googleCalendarUrl(meeting));
  assert.equal(url.origin + url.pathname, "https://calendar.google.com/calendar/render");
  assert.equal(url.searchParams.get("action"), "TEMPLATE");
  assert.equal(url.searchParams.get("text"), "Howick High demo & Q&A");
  assert.equal(url.searchParams.get("dates"), "20261110T090000Z/20261110T093000Z");
  assert.equal(url.searchParams.get("location"), meeting.location);
  assert.match(url.searchParams.get("details") ?? "", /Julie added you[\s\S]*Join: https:\/\/meet\.google\.com/);
});

test("Outlook link carries subject and ISO start and end", () => {
  const url = new URL(outlookCalendarUrl(meeting));
  assert.equal(url.hostname, "outlook.office.com");
  assert.equal(url.searchParams.get("subject"), meeting.title);
  assert.equal(url.searchParams.get("startdt"), "2026-11-10T09:00:00.000Z");
  assert.equal(url.searchParams.get("enddt"), "2026-11-10T09:30:00.000Z");
  assert.equal(url.searchParams.get("rru"), "addevent");
});

test("end time defaults to one hour, and a bad start gives no links", () => {
  const url = new URL(googleCalendarUrl({ title: "", startAt: meeting.startAt }));
  assert.equal(url.searchParams.get("dates"), "20261110T090000Z/20261110T100000Z");
  assert.equal(url.searchParams.get("text"), "Meeting");
  assert.equal(url.searchParams.get("location"), null);
  assert.equal(calendarLinks({ title: "x", startAt: "not a date" }), null);
  assert.equal(addToCalendarHtml(null), "");
  assert.equal(addToCalendarText(null), "");
});

test("links are added inside the email's wrapper and to the text", () => {
  const links = calendarLinks(meeting);
  const wrapped = withCalendarLinks({ subject: "s", text: "Hi", html: '<div style="font-family:Arial">Hi</div>' }, links);
  assert.match(wrapped.html, /^<div style="font-family:Arial">Hi<p[^>]*><strong>Add to my calendar:<\/strong>.*Google Calendar.*Outlook on the web<\/a><\/p><\/div>$/);
  assert.match(wrapped.html, /&amp;dates=/);
  assert.match(wrapped.text, /^Hi\n\nAdd to my calendar:\nGoogle Calendar: https:\/\/calendar\.google\.com/);
  const page = withCalendarLinks({ text: "x", html: "<html><body><h2>x</h2></body></html>" }, links);
  assert.match(page.html, /Outlook on the web<\/a><\/p><\/body><\/html>$/);
  const plain = withCalendarLinks({ text: "x", html: "<p>x</p>" }, links);
  assert.match(plain.html, /^<p>x<\/p><p/);
  assert.deepEqual(withCalendarLinks({ text: "x", html: "<p>x</p>" }, null), { text: "x", html: "<p>x</p>" });
});
