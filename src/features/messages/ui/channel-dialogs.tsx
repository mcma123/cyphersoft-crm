// Dialogs for Team Messages: create a channel, browse public channels, start a direct message, and
// view / add / leave channel members.
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Check, Globe, Hash, Lock, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  CHAT_GROUP_DM_MAX,
  channelNameError,
  normalizeChannelName,
} from "../../../../convex/chat.lib";
import { PersonAvatar } from "./message-body";
import type { ChatChannel } from "./messages-format";

function PeoplePicker({
  selected,
  onToggle,
  excludeIds,
  max,
}: {
  selected: Id<"users">[];
  onToggle: (id: Id<"users">) => void;
  excludeIds: string[];
  max?: number;
}) {
  const [query, setQuery] = useState("");
  const people = useQuery(api.chat.searchMembers, { query });
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search people"
          className="pl-8"
        />
      </div>
      <div className="max-h-64 space-y-0.5 overflow-y-auto rounded-md border border-border p-1">
        {people === undefined ? (
          <p className="p-2 text-xs text-muted-foreground">Loading…</p>
        ) : (
          people
            .filter((person) => !excludeIds.includes(person._id))
            .map((person) => {
              const on = selected.includes(person._id);
              const full = max !== undefined && selected.length >= max && !on;
              return (
                <button
                  key={person._id}
                  type="button"
                  disabled={full}
                  onClick={() => onToggle(person._id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted disabled:opacity-40",
                    on && "bg-sky-50 dark:bg-sky-500/10",
                  )}
                >
                  <PersonAvatar person={person} size="sm" />
                  <span className="font-medium">{person.fullName}</span>
                  {person.online ? <span className="h-2 w-2 rounded-full bg-emerald-500" /> : null}
                  <span className="ml-auto">
                    {on ? <Check className="h-4 w-4 text-sky-600" /> : null}
                  </span>
                </button>
              );
            })
        )}
      </div>
    </div>
  );
}

export function CreateChannelDialog({
  open,
  onOpenChange,
  meId,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meId: string;
  onCreated: (channelId: string) => void;
}) {
  const createChannel = useMutation(api.chat.createChannel);
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [kind, setKind] = useState<"public" | "private">("public");
  const [members, setMembers] = useState<Id<"users">[]>([]);
  const [saving, setSaving] = useState(false);
  const normalized = normalizeChannelName(name);
  const error = name ? channelNameError(normalized) : null;

  const reset = () => {
    setName("");
    setTopic("");
    setKind("public");
    setMembers([]);
  };
  const submit = async () => {
    setSaving(true);
    try {
      const channelId = await createChannel({
        name,
        kind,
        topic: topic || undefined,
        memberIds: members,
      });
      toast.success(`#${normalized} created`);
      reset();
      onOpenChange(false);
      onCreated(channelId);
    } catch (err) {
      toast.error(readableErrorMessage(err, "Couldn't create the channel."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Create a channel</DialogTitle>
          <DialogDescription>
            Channels are where your team talks about a topic, like #sales or #deals-gauteng.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="channel-name">Name</Label>
            <div className="relative">
              <Hash className="absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                id="channel-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. deals-gauteng"
                className="pl-8"
                maxLength={60}
              />
            </div>
            {name && normalized !== name ? (
              <p className="text-xs text-muted-foreground">Will be #{normalized}</p>
            ) : null}
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="channel-topic">Topic (optional)</Label>
            <Input
              id="channel-topic"
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              placeholder="What's this channel about?"
              maxLength={250}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(["public", "private"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setKind(option)}
                className={cn(
                  "rounded-lg border p-3 text-left",
                  kind === option
                    ? "border-sky-600 ring-1 ring-sky-600"
                    : "border-border hover:bg-muted",
                )}
              >
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  {option === "public" ? (
                    <Globe className="h-4 w-4" />
                  ) : (
                    <Lock className="h-4 w-4" />
                  )}
                  {option === "public" ? "Public" : "Private"}
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {option === "public"
                    ? "Anyone in the team can find and join."
                    : "Only people you invite can see it."}
                </span>
              </button>
            ))}
          </div>
          <div className="space-y-1.5">
            <Label>Add people (optional)</Label>
            <PeoplePicker
              selected={members}
              excludeIds={[meId]}
              onToggle={(id) =>
                setMembers((current) =>
                  current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
                )
              }
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={saving || !name || Boolean(error)}>
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function BrowseChannelsDialog({
  open,
  onOpenChange,
  onOpen,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpen: (channelId: string) => void;
}) {
  const channels = useQuery(api.chat.browseChannels, open ? {} : "skip");
  const joinChannel = useMutation(api.chat.joinChannel);
  const [query, setQuery] = useState("");
  const visible = (channels ?? []).filter(
    (channel) =>
      !query ||
      channel.name.includes(query.toLowerCase()) ||
      channel.topic?.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Browse channels</DialogTitle>
          <DialogDescription>Public channels anyone in the team can join.</DialogDescription>
        </DialogHeader>
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search channels"
        />
        <div className="max-h-96 divide-y divide-border overflow-y-auto rounded-md border border-border">
          {channels === undefined ? (
            <p className="p-3 text-sm text-muted-foreground">Loading…</p>
          ) : visible.length === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">No channels found.</p>
          ) : (
            visible.map((channel) => (
              <div key={channel._id} className="flex items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1 text-sm font-semibold">
                    <Hash className="h-3.5 w-3.5" />
                    {channel.name}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {channel.memberCount} {channel.memberCount === 1 ? "member" : "members"}
                    {channel.topic ? ` · ${channel.topic}` : ""}
                  </p>
                </div>
                {channel.isMember ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      onOpenChange(false);
                      onOpen(channel._id);
                    }}
                  >
                    Open
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={async () => {
                      try {
                        await joinChannel({ channelId: channel._id });
                        onOpenChange(false);
                        onOpen(channel._id);
                      } catch (err) {
                        toast.error(readableErrorMessage(err, "Couldn't join the channel."));
                      }
                    }}
                  >
                    Join
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function NewDmDialog({
  open,
  onOpenChange,
  meId,
  onOpened,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meId: string;
  onOpened: (channelId: string) => void;
}) {
  const openDm = useMutation(api.chat.openDm);
  const [people, setPeople] = useState<Id<"users">[]>([]);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) setPeople([]);
        onOpenChange(value);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New message</DialogTitle>
          <DialogDescription>
            Pick one person, or up to {CHAT_GROUP_DM_MAX - 1} for a group message.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <PeoplePicker
            selected={people}
            excludeIds={[meId]}
            max={CHAT_GROUP_DM_MAX - 1}
            onToggle={(id) =>
              setPeople((current) =>
                current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
              )
            }
          />
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={people.length === 0}
            onClick={async () => {
              try {
                const channelId = await openDm({ userIds: people });
                setPeople([]);
                onOpenChange(false);
                onOpened(channelId);
              } catch (err) {
                toast.error(readableErrorMessage(err, "Couldn't start the conversation."));
              }
            }}
          >
            Start
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MembersDialog({
  open,
  onOpenChange,
  channel,
  onLeft,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channel: ChatChannel;
  onLeft: () => void;
}) {
  const addMembers = useMutation(api.chat.addMembers);
  const leaveChannel = useMutation(api.chat.leaveChannel);
  const archiveChannel = useMutation(api.chat.archiveChannel);
  const updateChannel = useMutation(api.chat.updateChannel);
  const [adding, setAdding] = useState<Id<"users">[]>([]);
  const [topic, setTopic] = useState(channel.topic ?? "");
  const channelId = channel._id as Id<"chat_channels">;
  const isDm = channel.kind === "dm";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isDm ? channel.title : `#${channel.title}`}</DialogTitle>
          <DialogDescription>
            {channel.members.length} {channel.members.length === 1 ? "member" : "members"}
          </DialogDescription>
        </DialogHeader>
        {!isDm && channel.isMember ? (
          <div className="flex gap-2">
            <Input
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              placeholder="Channel topic"
              maxLength={250}
            />
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  await updateChannel({ channelId, topic });
                  toast.success("Topic updated");
                } catch (err) {
                  toast.error(readableErrorMessage(err, "Couldn't update the topic."));
                }
              }}
            >
              Save
            </Button>
          </div>
        ) : null}
        <div className="max-h-56 space-y-0.5 overflow-y-auto rounded-md border border-border p-1">
          {channel.members.map((person) => (
            <div key={person._id} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm">
              <PersonAvatar person={person} size="sm" />
              <span className="font-medium">{person.fullName}</span>
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  person.online ? "bg-emerald-500" : "bg-muted-foreground/30",
                )}
              />
              {person.role === "owner" && !isDm ? (
                <span className="ml-auto text-xs text-muted-foreground">Channel owner</span>
              ) : null}
            </div>
          ))}
        </div>
        {!isDm && channel.isMember && !channel.archived ? (
          <div className="space-y-2">
            <Label>Add people</Label>
            <PeoplePicker
              selected={adding}
              excludeIds={channel.members.map((person) => person._id)}
              onToggle={(id) =>
                setAdding((current) =>
                  current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
                )
              }
            />
            <Button
              size="sm"
              disabled={adding.length === 0}
              onClick={async () => {
                try {
                  const result = await addMembers({ channelId, userIds: adding });
                  toast.success(
                    `Added ${result.added} ${result.added === 1 ? "person" : "people"}`,
                  );
                  setAdding([]);
                } catch (err) {
                  toast.error(readableErrorMessage(err, "Couldn't add people."));
                }
              }}
            >
              Add {adding.length || ""}
            </Button>
          </div>
        ) : null}
        <DialogFooter className="gap-2 sm:justify-between">
          <div className="flex gap-2">
            {!isDm && channel.isMember && !channel.isGeneral ? (
              <Button
                variant="outline"
                onClick={async () => {
                  try {
                    await leaveChannel({ channelId });
                    onOpenChange(false);
                    onLeft();
                  } catch (err) {
                    toast.error(readableErrorMessage(err, "Couldn't leave the channel."));
                  }
                }}
              >
                Leave channel
              </Button>
            ) : null}
            {channel.canManage && !channel.isGeneral && !channel.archived ? (
              <Button
                variant="outline"
                className="text-destructive"
                onClick={async () => {
                  if (
                    !window.confirm(`Archive #${channel.title}? Nobody can post in it afterwards.`)
                  )
                    return;
                  try {
                    await archiveChannel({ channelId });
                    onOpenChange(false);
                    onLeft();
                  } catch (err) {
                    toast.error(readableErrorMessage(err, "Couldn't archive the channel."));
                  }
                }}
              >
                Archive
              </Button>
            ) : null}
          </div>
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
