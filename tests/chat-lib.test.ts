import assert from "node:assert/strict";
import test from "node:test";
import {
  canDeleteMessage,
  canEditMessage,
  canManageChannel,
  canPostInChannel,
  canSeeChannel,
  canViewChatRecord,
  channelNameError,
  dmKeyFor,
  groupMessages,
  isOnline,
  isSingleEmoji,
  messageBodyError,
  normalizeChannelName,
  parseMentions,
  splitMentions,
  validateChatFile,
} from "../convex/chat.lib.ts";

const people = [
  { id: "u1", fullName: "Ann Lee", username: "ann" },
  { id: "u2", fullName: "Ann", username: "annie" },
  { id: "u3", fullName: "Thabo Nkosi", username: "thabo" },
];

test("channel names are normalised and checked", () => {
  assert.equal(normalizeChannelName("  #Deals Gauteng! "), "deals-gauteng");
  assert.equal(normalizeChannelName("Sales__Team--2026"), "sales-team-2026");
  assert.equal(channelNameError("deals-gauteng"), null);
  assert.ok(channelNameError("a"));
  assert.ok(channelNameError("x".repeat(41)));
  assert.ok(channelNameError("Bad Name"));
});

test("a DM key is the same whatever order people are listed in", () => {
  assert.equal(dmKeyFor(["b", "a", "b"]), "a,b");
  assert.equal(dmKeyFor(["a", "b"]), dmKeyFor(["b", "a"]));
});

test("mentions find full names, usernames and @channel, longest name first", () => {
  assert.deepEqual(parseMentions("Hi @Ann Lee, can you check?", people).userIds, ["u1"]);
  assert.deepEqual(parseMentions("@annie and @thabo please", people).userIds.sort(), ["u2", "u3"]);
  assert.deepEqual(parseMentions("email ann@example.com", people).userIds, []);
  assert.equal(parseMentions("heads up @channel", people).channel, true);
  assert.equal(parseMentions("no mentions here", people).channel, false);
  assert.deepEqual(parseMentions("@Annabel hi", people).userIds, []);
});

test("mention highlighting splits text without losing any of it", () => {
  const spans = splitMentions("Hi @Ann Lee and @channel!", ["Ann Lee", "Ann"]);
  assert.equal(spans.map((span) => span.text).join(""), "Hi @Ann Lee and @channel!");
  assert.deepEqual(
    spans.filter((span) => span.mention).map((span) => span.text),
    ["@Ann Lee", "@channel"],
  );
  assert.deepEqual(splitMentions("plain text", ["Ann"]), [{ text: "plain text", mention: false }]);
});

test("files over 25 MB and program files are refused", () => {
  assert.equal(validateChatFile({ name: "quote.pdf", size: 1000 }), null);
  assert.ok(validateChatFile({ name: "big.zip", size: 26 * 1024 * 1024 }));
  assert.ok(validateChatFile({ name: "setup.exe", size: 1000 }));
  assert.ok(validateChatFile({ name: "empty.txt", size: 0 }));
});

test("message body rules", () => {
  assert.ok(messageBodyError("   ", false));
  assert.equal(messageBodyError("", true), null);
  assert.ok(messageBodyError("x".repeat(4001), false));
});

test("channel visibility and posting", () => {
  assert.equal(canSeeChannel({ kind: "public" }, false), true);
  assert.equal(canSeeChannel({ kind: "private" }, false), false);
  assert.equal(canSeeChannel({ kind: "dm" }, false), false);
  assert.equal(canSeeChannel({ kind: "private" }, true), true);
  assert.equal(canPostInChannel({ kind: "public" }, false), false);
  assert.equal(canPostInChannel({ kind: "public", archivedAt: 1 }, true), false);
  assert.equal(canPostInChannel({ kind: "dm" }, true), true);
});

test("who can manage channels and change messages", () => {
  const admin = { id: "a", profileKey: "admin" };
  const rep = { id: "r", profileKey: "sales_only" };
  const channel = { kind: "public" as const, createdByUserId: "x" };
  assert.equal(canManageChannel(channel, admin, null), true);
  assert.equal(canManageChannel(channel, rep, "member"), false);
  assert.equal(canManageChannel({ ...channel, createdByUserId: "r" }, rep, "member"), true);
  assert.equal(canManageChannel({ kind: "dm", createdByUserId: "r" }, rep, "owner"), false);

  const message = { authorUserId: "r" };
  assert.equal(canEditMessage(message, rep), true);
  assert.equal(canEditMessage(message, admin), false);
  assert.equal(canEditMessage({ ...message, deletedAt: 1 }, rep), false);
  assert.equal(canDeleteMessage(message, { kind: "public" }, admin), true);
  // Admins can't remove others' messages in private channels or DMs.
  assert.equal(canDeleteMessage(message, { kind: "private" }, admin), false);
  assert.equal(canDeleteMessage(message, { kind: "dm" }, admin), false);
  assert.equal(canDeleteMessage({ authorUserId: "a" }, { kind: "public" }, rep), false);
});

test("shared record cards follow the screens' access", () => {
  assert.equal(canViewChatRecord("lead", "product_stock_manager"), true);
  assert.equal(canViewChatRecord("contact", "product_stock_manager"), false);
  assert.equal(canViewChatRecord("task", "sales_only"), true);
  assert.equal(canViewChatRecord("lead", "superuser"), false);
});

test("messages are grouped by day and by author within 5 minutes", () => {
  const base = Date.UTC(2026, 11, 9, 8, 0);
  const rows = groupMessages(
    [
      { id: "1", authorUserId: "a", createdAt: base },
      { id: "2", authorUserId: "a", createdAt: base + 60_000 },
      { id: "3", authorUserId: "b", createdAt: base + 120_000 },
      { id: "4", authorUserId: "b", createdAt: base + 20 * 60_000 },
      { id: "5", authorUserId: "b", createdAt: base + 86_400_000 },
    ],
    base + 86_400_000,
    "UTC",
  );
  assert.deepEqual(
    rows.map((row) =>
      row.kind === "day" ? `day:${row.label}` : `${row.key}${row.continued ? "+" : ""}`,
    ),
    ["day:Yesterday", "1", "2+", "3", "4", "day:Today", "5"],
  );
});

test("presence and reactions", () => {
  assert.equal(isOnline(1_000, 60_000), true);
  assert.equal(isOnline(1_000, 1_000 + 3 * 60_000), false);
  assert.equal(isOnline(null, 1), false);
  assert.equal(isSingleEmoji("👍"), true);
  assert.equal(isSingleEmoji("❤️"), true);
  assert.equal(isSingleEmoji("hello"), false);
  assert.equal(isSingleEmoji(""), false);
});
