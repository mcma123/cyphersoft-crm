// One message in the feed or a thread: Slack-style row with hover toolbar, reactions, files, record
// cards, thread summary and inline editing.
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import {
  CheckSquare,
  Download,
  FileText,
  Link2,
  MessageSquareText,
  Pencil,
  SmilePlus,
  Target,
  Trash2,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import { COMPOSER_EMOJI, QUICK_REACTIONS, isImageType } from "../../../../convex/chat.lib";
import { MessageBody, PersonAvatar } from "./message-body";
import {
  fileSize,
  fullTimestamp,
  messageTime,
  relativeTime,
  type ChatMessage,
} from "./messages-format";

const RECORD_ICONS = { lead: Target, contact: UserRound, task: CheckSquare } as const;

export function EmojiGrid({
  emojis,
  onPick,
}: {
  emojis: readonly string[];
  onPick: (emoji: string) => void;
}) {
  return (
    <div className="grid grid-cols-8 gap-0.5">
      {emojis.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => onPick(emoji)}
          className="flex h-8 w-8 items-center justify-center rounded text-lg hover:bg-muted"
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}

function ToolbarButton({
  label,
  onClick,
  children,
  danger,
}: {
  label: string;
  onClick?: () => void;
  children: React.ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "flex h-8 w-8 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground",
        danger && "hover:text-destructive",
      )}
    >
      {children}
    </button>
  );
}

export function MessageItem({
  message,
  continued,
  names,
  inThread = false,
  canInteract,
  onOpenThread,
  highlighted = false,
}: {
  message: ChatMessage;
  continued: boolean;
  names: readonly string[];
  inThread?: boolean;
  canInteract: boolean;
  onOpenThread?: (messageId: string) => void;
  highlighted?: boolean;
}) {
  const toggleReaction = useMutation(api.chat.toggleReaction);
  const editMessage = useMutation(api.chat.editMessage);
  const deleteMessage = useMutation(api.chat.deleteMessage);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.body);
  const [pickerOpen, setPickerOpen] = useState(false);

  const react = (emoji: string) => {
    setPickerOpen(false);
    void toggleReaction({ messageId: message._id, emoji }).catch((error) =>
      toast.error(readableErrorMessage(error, "Couldn't add the reaction.")),
    );
  };
  const saveEdit = async () => {
    try {
      await editMessage({ messageId: message._id, body: draft });
      setEditing(false);
    } catch (error) {
      toast.error(readableErrorMessage(error, "Couldn't save the change."));
    }
  };
  const remove = async () => {
    if (!window.confirm("Delete this message? This can't be undone.")) return;
    try {
      await deleteMessage({ messageId: message._id });
    } catch (error) {
      toast.error(readableErrorMessage(error, "Couldn't delete the message."));
    }
  };
  const copyLink = () => {
    const thread = message.parentMessageId ?? message._id;
    const url = `${window.location.origin}/messages?channel=${message.channelId}&thread=${thread}`;
    void navigator.clipboard?.writeText(url).then(() => toast.success("Link copied"));
  };

  const images = message.attachments.filter((file) => isImageType(file.contentType) && file.url);
  const files = message.attachments.filter((file) => !(isImageType(file.contentType) && file.url));

  return (
    <div
      id={`message-${message._id}`}
      className={cn(
        "group relative flex gap-2 px-5 hover:bg-muted/50",
        continued ? "py-0.5" : "pt-2 pb-0.5",
        message.mentionsMe && "bg-amber-50/70 dark:bg-amber-500/5",
        highlighted && "bg-amber-100/80 dark:bg-amber-500/15",
      )}
    >
      <div className="w-9 shrink-0">
        {continued ? (
          <span className="invisible block pt-0.5 text-right text-[10px] text-muted-foreground group-hover:visible">
            {messageTime(message.createdAt)}
          </span>
        ) : (
          <PersonAvatar person={message.author} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {!continued ? (
          <div className="flex items-baseline gap-2">
            <span className="text-[15px] font-bold">{message.author.fullName}</span>
            <span
              className="text-xs text-muted-foreground"
              title={fullTimestamp(message.createdAt)}
            >
              {messageTime(message.createdAt)}
            </span>
          </div>
        ) : null}

        {message.deleted ? (
          <p className="text-sm text-muted-foreground italic">This message was deleted.</p>
        ) : editing ? (
          <div className="my-1 space-y-2 rounded-lg border border-border bg-card p-2">
            <Textarea
              value={draft}
              autoFocus
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setEditing(false);
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void saveEdit();
                }
              }}
              className="min-h-16 border-0 shadow-none focus-visible:ring-0"
            />
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button size="sm" onClick={() => void saveEdit()}>
                Save
              </Button>
            </div>
          </div>
        ) : message.body ? (
          <div>
            <MessageBody text={message.body} names={names} />
            {message.edited ? (
              <span className="text-[11px] text-muted-foreground">(edited)</span>
            ) : null}
          </div>
        ) : null}

        {images.length ? (
          <div className="mt-1 flex flex-wrap gap-2">
            {images.map((file) => (
              <a
                key={file.storageId}
                href={file.url ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
              >
                <img
                  src={file.url ?? undefined}
                  alt={file.name}
                  className="max-h-60 max-w-xs rounded-lg border border-border object-cover"
                  loading="lazy"
                />
              </a>
            ))}
          </div>
        ) : null}
        {files.length ? (
          <div className="mt-1 flex flex-wrap gap-2">
            {files.map((file) => (
              <a
                key={file.storageId}
                href={file.url ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                className="flex max-w-xs items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 hover:bg-muted"
              >
                <FileText className="h-6 w-6 shrink-0 text-sky-600" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{file.name}</span>
                  <span className="text-xs text-muted-foreground">{fileSize(file.size)}</span>
                </span>
                <Download className="h-4 w-4 shrink-0 text-muted-foreground" />
              </a>
            ))}
          </div>
        ) : null}
        {message.records.length ? (
          <div className="mt-1 flex flex-col gap-1.5">
            {message.records.map((record) => {
              const Icon = RECORD_ICONS[record.type];
              const body = (
                <>
                  <Icon className="h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{record.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {record.state === "ok"
                        ? `${record.type[0].toUpperCase()}${record.type.slice(1)}${record.detail ? ` · ${record.detail}` : ""}`
                        : record.state === "restricted"
                          ? "You don't have access to this record"
                          : "This record was deleted"}
                    </span>
                  </span>
                </>
              );
              return record.href ? (
                <Link
                  key={`${record.type}:${record.id}`}
                  to={record.href as never}
                  className="flex max-w-md items-center gap-2 rounded-lg border-l-4 border-primary bg-card px-3 py-2 shadow-sm hover:bg-muted"
                >
                  {body}
                </Link>
              ) : (
                <div
                  key={`${record.type}:${record.id}`}
                  className="flex max-w-md items-center gap-2 rounded-lg border-l-4 border-muted-foreground/40 bg-muted/40 px-3 py-2"
                >
                  {body}
                </div>
              );
            })}
          </div>
        ) : null}

        {message.reactions.length ? (
          <div className="mt-1 flex flex-wrap gap-1">
            {message.reactions.map((reaction) => (
              <button
                key={reaction.emoji}
                type="button"
                disabled={!canInteract}
                onClick={() => react(reaction.emoji)}
                title={reaction.names.join(", ")}
                className={cn(
                  "flex h-6 items-center gap-1 rounded-full border px-2 text-xs",
                  reaction.mine
                    ? "border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200"
                    : "border-border bg-card hover:border-foreground/30",
                )}
              >
                <span className="text-sm">{reaction.emoji}</span>
                <span className="font-semibold">{reaction.count}</span>
              </button>
            ))}
          </div>
        ) : null}

        {!inThread && message.replyCount > 0 ? (
          <button
            type="button"
            onClick={() => onOpenThread?.(message._id)}
            className="mt-1 flex items-center gap-2 rounded-md border border-transparent px-1 py-0.5 text-xs hover:border-border hover:bg-card"
          >
            <span className="flex -space-x-1">
              {message.replyFaces.map((face) => (
                <PersonAvatar key={face._id} person={face} size="xs" />
              ))}
            </span>
            <span className="font-bold text-sky-700 dark:text-sky-300">
              {message.replyCount} {message.replyCount === 1 ? "reply" : "replies"}
            </span>
            {message.lastReplyAt ? (
              <span className="text-muted-foreground">
                Last reply {relativeTime(message.lastReplyAt)}
              </span>
            ) : null}
          </button>
        ) : null}
      </div>

      {!message.deleted && !editing && canInteract ? (
        <div
          className={cn(
            "absolute -top-4 right-5 z-10 hidden items-center rounded-lg border border-border bg-card p-0.5 shadow-sm group-hover:flex",
            pickerOpen && "flex",
          )}
        >
          {QUICK_REACTIONS.slice(0, 3).map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => react(emoji)}
              className="flex h-8 w-8 items-center justify-center rounded text-base hover:bg-muted"
              title={`React ${emoji}`}
            >
              {emoji}
            </button>
          ))}
          <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
            <PopoverTrigger asChild>
              <span>
                <ToolbarButton label="Add reaction">
                  <SmilePlus className="h-4 w-4" />
                </ToolbarButton>
              </span>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-auto p-2">
              <EmojiGrid
                emojis={[
                  ...QUICK_REACTIONS,
                  ...COMPOSER_EMOJI.filter((e) => !QUICK_REACTIONS.includes(e as never)),
                ]}
                onPick={react}
              />
            </PopoverContent>
          </Popover>
          {!inThread ? (
            <ToolbarButton label="Reply in thread" onClick={() => onOpenThread?.(message._id)}>
              <MessageSquareText className="h-4 w-4" />
            </ToolbarButton>
          ) : null}
          <ToolbarButton label="Copy link" onClick={copyLink}>
            <Link2 className="h-4 w-4" />
          </ToolbarButton>
          {message.canEdit ? (
            <ToolbarButton
              label="Edit message"
              onClick={() => {
                setDraft(message.body);
                setEditing(true);
              }}
            >
              <Pencil className="h-4 w-4" />
            </ToolbarButton>
          ) : null}
          {message.canDelete ? (
            <ToolbarButton label="Delete message" onClick={() => void remove()} danger>
              <Trash2 className="h-4 w-4" />
            </ToolbarButton>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
