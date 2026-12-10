// Message box: Enter sends, Shift+Enter adds a line, @ opens people suggestions, plus emoji, files
// (button or drag-and-drop) and CRM record cards.
import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  AtSign,
  Bold,
  CheckSquare,
  Code,
  Loader2,
  Paperclip,
  SendHorizontal,
  Smile,
  Target,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  CHAT_MAX_ATTACHMENTS,
  CHAT_MAX_RECORDS,
  COMPOSER_EMOJI,
  CHAT_MESSAGE_MAX,
} from "../../../../convex/chat.lib";
import { EmojiGrid } from "./message-item";
import { PersonAvatar } from "./message-body";
import { fileSize, type ChatPerson, type ChatRecordOption } from "./messages-format";
import { useChatUpload, type UploadedFile } from "./use-chat-upload";

type PendingFile = { key: string; name: string; size: number; uploaded: UploadedFile | null };

const RECORD_ICONS = { lead: Target, contact: UserRound, task: CheckSquare } as const;

function mentionToken(text: string, caret: number) {
  const before = text.slice(0, caret);
  const match = /(^|\s)@([\w.-]*(?: [\w.-]*)?)$/.exec(before);
  if (!match) return null;
  return { query: match[2], start: caret - match[2].length - 1 };
}

export function Composer({
  channelId,
  parentMessageId,
  placeholder,
  members,
  restrictMentions,
  disabled,
  disabledReason,
  autoFocus,
  assistantTarget,
}: {
  channelId: Id<"chat_channels">;
  parentMessageId?: Id<"chat_messages">;
  placeholder: string;
  members: ChatPerson[];
  restrictMentions: boolean;
  disabled?: boolean;
  disabledReason?: string;
  autoFocus?: boolean;
  assistantTarget?: string;
}) {
  const sendMessage = useMutation(api.chat.sendMessage);
  const upload = useChatUpload();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [records, setRecords] = useState<ChatRecordOption[]>([]);
  const [sending, setSending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [recordOpen, setRecordOpen] = useState(false);
  const [recordQuery, setRecordQuery] = useState("");
  const [mentionIndex, setMentionIndex] = useState(0);

  const token = mentionToken(text, caret);
  const everyone = useQuery(
    api.chat.searchMembers,
    token && !restrictMentions ? { query: token.query.split(" ")[0] } : "skip",
  );
  const suggestions = useMemo(() => {
    if (!token) return [];
    const needle = token.query.toLowerCase();
    const pool = restrictMentions ? members : (everyone ?? members);
    const people = pool
      .filter(
        (person) =>
          person.fullName.toLowerCase().includes(needle) ||
          person.username.toLowerCase().includes(needle),
      )
      .slice(0, 8);
    const special =
      !restrictMentions || members.length > 2
        ? ["channel"].filter((word) => word.startsWith(needle))
        : [];
    return [
      ...special.map((word) => ({ special: word as string })),
      ...people.map((person) => ({ person })),
    ];
  }, [token, members, everyone, restrictMentions]);
  const recordOptions = useQuery(
    api.chat.searchRecords,
    recordOpen && recordQuery.trim().length >= 2 ? { query: recordQuery } : "skip",
  );

  const uploading = files.some((file) => !file.uploaded);
  const canSend =
    !disabled &&
    !sending &&
    !uploading &&
    (text.trim().length > 0 || files.length > 0 || records.length > 0);

  const insertAt = (start: number, end: number, value: string) => {
    const next = text.slice(0, start) + value + text.slice(end);
    setText(next);
    const position = start + value.length;
    setCaret(position);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(position, position);
    });
  };

  const pickMention = (choice: (typeof suggestions)[number]) => {
    if (!token) return;
    const label = "special" in choice ? choice.special : choice.person.fullName;
    insertAt(token.start, caret, `@${label} `);
    setMentionIndex(0);
  };

  const wrapSelection = (marker: string) => {
    const element = textareaRef.current;
    if (!element) return;
    const { selectionStart, selectionEnd } = element;
    const selected =
      text.slice(selectionStart, selectionEnd) || (marker === "**" ? "bold" : "code");
    insertAt(selectionStart, selectionEnd, `${marker}${selected}${marker}`);
  };

  const addFiles = (list: FileList | File[]) => {
    const incoming = [...list].slice(0, Math.max(0, CHAT_MAX_ATTACHMENTS - files.length));
    if (list.length > incoming.length)
      toast.error(`You can attach up to ${CHAT_MAX_ATTACHMENTS} files.`);
    for (const file of incoming) {
      const key = `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`;
      setFiles((current) => [
        ...current,
        { key, name: file.name, size: file.size, uploaded: null },
      ]);
      upload(file)
        .then((uploaded) =>
          setFiles((current) =>
            current.map((item) => (item.key === key ? { ...item, uploaded } : item)),
          ),
        )
        .catch((error) => {
          setFiles((current) => current.filter((item) => item.key !== key));
          toast.error(readableErrorMessage(error, `"${file.name}" didn't upload.`));
        });
    }
  };

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      await sendMessage({
        channelId,
        parentMessageId,
        body: text,
        attachments: files.flatMap((file) =>
          file.uploaded ? [{ storageId: file.uploaded.storageId, name: file.uploaded.name }] : [],
        ),
        recordRefs: records.map((record) => ({ type: record.type, id: record.id })),
      });
      setText("");
      setCaret(0);
      setFiles([]);
      setRecords([]);
      requestAnimationFrame(() => textareaRef.current?.focus());
    } catch (error) {
      toast.error(readableErrorMessage(error, "Couldn't send the message."));
    } finally {
      setSending(false);
    }
  };

  if (disabled) {
    return (
      <div className="mx-5 mb-4 rounded-lg border border-border bg-muted/40 px-4 py-3 text-center text-sm text-muted-foreground">
        {disabledReason ?? "You can't post here."}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative mx-5 mb-4 rounded-lg border border-input bg-card shadow-sm focus-within:border-foreground/40",
        dragging && "border-sky-500 ring-2 ring-sky-500/30",
      )}
      data-assistant-target={assistantTarget}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        setDragging(false);
        addFiles(event.dataTransfer.files);
      }}
    >
      {token && suggestions.length ? (
        <div className="absolute right-0 bottom-full left-0 mb-1 max-h-64 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-lg">
          {suggestions.map((choice, index) => (
            <button
              key={"special" in choice ? choice.special : choice.person._id}
              type="button"
              onMouseDown={(event) => {
                event.preventDefault();
                pickMention(choice);
              }}
              className={cn(
                "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm",
                index === mentionIndex ? "bg-sky-600 text-white" : "hover:bg-muted",
              )}
            >
              {"special" in choice ? (
                <>
                  <AtSign className="h-4 w-4" />
                  <span className="font-semibold">@channel</span>
                  <span
                    className={cn(
                      "text-xs",
                      index === mentionIndex ? "text-white/80" : "text-muted-foreground",
                    )}
                  >
                    Notify everyone in this conversation
                  </span>
                </>
              ) : (
                <>
                  <PersonAvatar person={choice.person} size="sm" />
                  <span className="font-semibold">{choice.person.fullName}</span>
                  <span
                    className={cn(
                      "text-xs",
                      index === mentionIndex ? "text-white/80" : "text-muted-foreground",
                    )}
                  >
                    @{choice.person.username}
                  </span>
                  {choice.person.online ? (
                    <span className="ml-auto h-2 w-2 rounded-full bg-emerald-500" />
                  ) : null}
                </>
              )}
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex items-center gap-0.5 border-b border-border/60 px-2 py-1">
        <button
          type="button"
          title="Bold"
          onClick={() => wrapSelection("**")}
          className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Bold className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="Code"
          onClick={() => wrapSelection("`")}
          className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Code className="h-4 w-4" />
        </button>
      </div>

      <textarea
        ref={textareaRef}
        value={text}
        autoFocus={autoFocus}
        maxLength={CHAT_MESSAGE_MAX}
        rows={1}
        placeholder={placeholder}
        onChange={(event) => {
          setText(event.target.value);
          setCaret(event.target.selectionStart);
          setMentionIndex(0);
        }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onPaste={(event) => {
          if (event.clipboardData.files.length) {
            event.preventDefault();
            addFiles(event.clipboardData.files);
          }
        }}
        onKeyDown={(event) => {
          if (token && suggestions.length) {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setMentionIndex((index) => (index + 1) % suggestions.length);
              return;
            }
            if (event.key === "ArrowUp") {
              event.preventDefault();
              setMentionIndex((index) => (index - 1 + suggestions.length) % suggestions.length);
              return;
            }
            if (event.key === "Enter" || event.key === "Tab") {
              event.preventDefault();
              pickMention(suggestions[Math.min(mentionIndex, suggestions.length - 1)]);
              return;
            }
          }
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void send();
          }
        }}
        className="block max-h-60 min-h-11 w-full resize-none bg-transparent px-3 py-2.5 text-sm outline-none [field-sizing:content] placeholder:text-muted-foreground"
      />

      {files.length || records.length ? (
        <div className="flex flex-wrap gap-2 px-3 pb-2">
          {files.map((file) => (
            <span
              key={file.key}
              className="flex items-center gap-2 rounded-md border border-border bg-muted/50 px-2 py-1 text-xs"
            >
              {file.uploaded ? (
                <Paperclip className="h-3.5 w-3.5" />
              ) : (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              )}
              <span className="max-w-40 truncate font-medium">{file.name}</span>
              <span className="text-muted-foreground">{fileSize(file.size)}</span>
              <button
                type="button"
                aria-label={`Remove ${file.name}`}
                onClick={() =>
                  setFiles((current) => current.filter((item) => item.key !== file.key))
                }
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
          {records.map((record) => {
            const Icon = RECORD_ICONS[record.type];
            return (
              <span
                key={`${record.type}:${record.id}`}
                className="flex items-center gap-2 rounded-md border-l-4 border-primary bg-muted/50 px-2 py-1 text-xs"
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="max-w-48 truncate font-medium">{record.label}</span>
                <button
                  type="button"
                  aria-label={`Remove ${record.label}`}
                  onClick={() => setRecords((current) => current.filter((item) => item !== record))}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            );
          })}
        </div>
      ) : null}

      <div className="flex items-center gap-0.5 px-2 pb-2">
        <input
          ref={fileRef}
          type="file"
          multiple
          className="hidden"
          onChange={(event) => {
            if (event.target.files) addFiles(event.target.files);
            event.target.value = "";
          }}
        />
        <button
          type="button"
          title="Attach files"
          onClick={() => fileRef.current?.click()}
          className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Paperclip className="h-4 w-4" />
        </button>
        <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              title="Emoji"
              className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Smile className="h-4 w-4" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-2">
            <EmojiGrid
              emojis={COMPOSER_EMOJI}
              onPick={(emoji) => {
                setEmojiOpen(false);
                insertAt(caret, caret, emoji);
              }}
            />
          </PopoverContent>
        </Popover>
        <button
          type="button"
          title="Mention someone"
          onClick={() =>
            insertAt(caret, caret, text && !/\s$/.test(text.slice(0, caret)) ? " @" : "@")
          }
          className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <AtSign className="h-4 w-4" />
        </button>
        <Popover open={recordOpen} onOpenChange={setRecordOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              title="Share a lead, contact or task"
              disabled={records.length >= CHAT_MAX_RECORDS}
              className="flex items-center gap-1 rounded p-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
            >
              <Target className="h-4 w-4" />
              <span className="hidden sm:inline">Share record</span>
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 p-2">
            <Input
              autoFocus
              value={recordQuery}
              onChange={(event) => setRecordQuery(event.target.value)}
              placeholder="Search leads, contacts and tasks…"
              className="h-8"
            />
            <div className="mt-2 max-h-64 space-y-0.5 overflow-y-auto">
              {recordQuery.trim().length < 2 ? (
                <p className="px-2 py-1 text-xs text-muted-foreground">Type at least 2 letters.</p>
              ) : recordOptions === undefined ? (
                <p className="px-2 py-1 text-xs text-muted-foreground">Searching…</p>
              ) : recordOptions.length === 0 ? (
                <p className="px-2 py-1 text-xs text-muted-foreground">Nothing found.</p>
              ) : (
                recordOptions.map((option) => {
                  const Icon = RECORD_ICONS[option.type];
                  return (
                    <button
                      key={`${option.type}:${option.id}`}
                      type="button"
                      onClick={() => {
                        setRecords((current) =>
                          current.some((item) => item.id === option.id)
                            ? current
                            : [...current, option],
                        );
                        setRecordOpen(false);
                        setRecordQuery("");
                      }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-muted"
                    >
                      <Icon className="h-4 w-4 shrink-0 text-primary" />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{option.label}</span>
                        <span className="block truncate text-xs text-muted-foreground capitalize">
                          {option.type} · {option.detail}
                        </span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </PopoverContent>
        </Popover>
        <span className="ml-auto hidden text-[11px] text-muted-foreground md:inline">
          <b>Enter</b> to send · <b>Shift+Enter</b> new line
        </span>
        <button
          type="button"
          onClick={() => void send()}
          disabled={!canSend}
          title="Send"
          className={cn(
            "ml-2 flex h-8 w-9 items-center justify-center rounded-md",
            canSend ? "bg-emerald-700 text-white hover:bg-emerald-800" : "text-muted-foreground/50",
          )}
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <SendHorizontal className="h-4 w-4" />
          )}
        </button>
      </div>
    </div>
  );
}
