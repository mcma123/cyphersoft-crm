import { useEffect, useMemo, useRef, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { CalendarClock, FileText, ImagePlus, LoaderCircle, Send, Save, Video, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  SOCIAL_PLATFORMS,
  destinationText,
  isSocialPlatform,
  validateSocialDraft,
  type SocialDestination,
  type SocialDestinationOptions,
  type SocialMediaItem,
} from "../../../../convex/social.lib";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  browserTimeZone,
  platformColor,
  platformIcon,
  platformLabel,
  toLocalInputValue,
  type SocialAccount,
} from "./social-format";
import { socialError, useSocialMediaUpload } from "./use-social";

type UploadingFile = { key: string; name: string; progress: number };
type Mode = "now" | "scheduled" | "draft";

export function ComposePanel({
  accounts,
  editPostId,
  onDone,
}: {
  accounts: SocialAccount[];
  editPostId: Id<"social_posts"> | null;
  onDone: () => void;
}) {
  const editing = useQuery(api.social.getPost, editPostId ? { postId: editPostId } : "skip");
  const savePost = useMutation(api.social.savePost);
  const submitPost = useAction(api.socialActions.submitPost);
  const uploadMedia = useSocialMediaUpload();
  const fileInput = useRef<HTMLInputElement>(null);

  const [content, setContent] = useState("");
  const [media, setMedia] = useState<SocialMediaItem[]>([]);
  const [uploading, setUploading] = useState<UploadingFile[]>([]);
  const [destinations, setDestinations] = useState<Record<string, SocialDestination>>({});
  const [mode, setMode] = useState<Mode>("now");
  const [scheduledAt, setScheduledAt] = useState(() => toLocalInputValue(Date.now() + 60 * 60 * 1000));
  const [busy, setBusy] = useState(false);
  const [loadedId, setLoadedId] = useState<string | null>(null);

  const connected = useMemo(() => accounts.filter((account) => account.status === "connected"), [accounts]);

  // Load the post being edited once.
  useEffect(() => {
    if (!editing || loadedId === editing._id) return;
    setLoadedId(editing._id);
    setContent(editing.content);
    setMedia(editing.media);
    setDestinations(Object.fromEntries(editing.destinations.map((d) => [d.zernioAccountId, d])));
    setMode(editing.mode === "draft" ? "now" : editing.mode);
    if (editing.scheduledFor) setScheduledAt(toLocalInputValue(editing.scheduledFor));
  }, [editing, loadedId]);

  const destinationList = Object.values(destinations);
  const scheduledMs = Date.parse(scheduledAt);
  const draft = {
    content,
    media,
    destinations: destinationList,
    mode,
    scheduledFor: mode === "scheduled" && Number.isFinite(scheduledMs) ? scheduledMs : undefined,
    timezone: browserTimeZone(),
  };
  const problems = mode === "draft" ? [] : validateSocialDraft(draft, Date.now());

  function toggleAccount(account: SocialAccount) {
    if (!isSocialPlatform(account.platform)) return;
    const platform = account.platform;
    setDestinations((current) => {
      const next = { ...current };
      if (next[account.zernioAccountId]) delete next[account.zernioAccountId];
      else
        next[account.zernioAccountId] = {
          zernioAccountId: account.zernioAccountId,
          platform,
          options: platform === "youtube" ? { youtubeVisibility: "public" } : platform === "tiktok" ? { tiktokAllowComment: true, tiktokCommercial: "none" } : {},
        };
      return next;
    });
  }

  function updateDestination(accountId: string, patch: Partial<SocialDestination>, options?: Partial<SocialDestinationOptions>) {
    setDestinations((current) => {
      const existing = current[accountId];
      if (!existing) return current;
      return { ...current, [accountId]: { ...existing, ...patch, options: { ...existing.options, ...options } } };
    });
  }

  async function addFiles(files: FileList | null) {
    if (!files) return;
    for (const file of Array.from(files).slice(0, 10)) {
      const key = `${file.name}-${file.size}-${Math.random()}`;
      setUploading((current) => [...current, { key, name: file.name, progress: 0 }]);
      try {
        const item = await uploadMedia(file, (progress) =>
          setUploading((current) => current.map((u) => (u.key === key ? { ...u, progress } : u))),
        );
        setMedia((current) => [...current, item]);
      } catch (error) {
        toast.error(`${file.name}: ${socialError(error, "Upload failed.")}`);
      } finally {
        setUploading((current) => current.filter((u) => u.key !== key));
      }
    }
  }

  function reset() {
    setContent("");
    setMedia([]);
    setDestinations({});
    setMode("now");
    setLoadedId(null);
  }

  async function submit(chosen: Mode) {
    setBusy(true);
    try {
      const postId = await savePost({
        postId: editPostId ?? undefined,
        content,
        media,
        destinations: destinationList,
        mode: chosen,
        scheduledFor: chosen === "scheduled" && Number.isFinite(scheduledMs) ? scheduledMs : undefined,
        timezone: browserTimeZone(),
      });
      if (chosen === "draft") {
        toast.success("Draft saved.");
      } else {
        const result = await submitPost({ postId });
        toast.success(
          chosen === "scheduled"
            ? "Scheduled. It will publish automatically."
            : result.status === "published"
              ? "Published."
              : "Sent. It's publishing now.",
        );
      }
      reset();
      onDone();
    } catch (error) {
      toast.error(socialError(error, "Couldn't save the post."));
    } finally {
      setBusy(false);
    }
  }

  if (connected.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          No social accounts are connected yet. An admin can connect LinkedIn, Facebook, Instagram, TikTok and more on the
          Accounts tab.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <Card>
        <CardHeader>
          <CardTitle>{editPostId ? "Edit post" : "Create a post"}</CardTitle>
          <CardDescription>Write once, choose where it goes, and fine-tune each platform if you need to.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <Label>Post to</Label>
            <div className="flex flex-wrap gap-2">
              {connected.map((account) => {
                const Icon = platformIcon(account.platform);
                const selected = Boolean(destinations[account.zernioAccountId]);
                return (
                  <button
                    key={account.zernioAccountId}
                    type="button"
                    onClick={() => toggleAccount(account)}
                    className={cn(
                      "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors",
                      selected ? "border-primary bg-primary/10" : "hover:bg-muted",
                    )}
                  >
                    <Icon className={cn("h-4 w-4", platformColor(account.platform))} />
                    <span className="max-w-[180px] truncate">{account.displayName}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="social-content">Text</Label>
            <Textarea
              id="social-content"
              rows={7}
              value={content}
              placeholder="What do you want to share?"
              onChange={(event) => setContent(event.target.value)}
            />
            <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
              {destinationList.map((destination) => {
                const length = destinationText({ content }, destination).length;
                const max = SOCIAL_PLATFORMS[destination.platform].maxChars;
                return (
                  <span key={destination.zernioAccountId} className={cn(length > max && "font-medium text-destructive")}>
                    {platformLabel(destination.platform)}: {length.toLocaleString("en-ZA")}/{max.toLocaleString("en-ZA")}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <Label>Images, videos or PDF</Label>
            <div className="flex flex-wrap gap-3">
              {media.map((item, index) => (
                <div key={item.url} className="relative h-24 w-24 overflow-hidden rounded-md border bg-muted">
                  {item.type === "image" || item.type === "gif" ? (
                    <img src={item.url} alt={item.filename} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-1 p-1 text-center text-[10px] text-muted-foreground">
                      {item.type === "video" ? <Video className="h-6 w-6" /> : <FileText className="h-6 w-6" />}
                      <span className="line-clamp-2">{item.filename}</span>
                    </div>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${item.filename}`}
                    className="absolute right-1 top-1 rounded-full bg-background/90 p-0.5"
                    onClick={() => setMedia((current) => current.filter((_, i) => i !== index))}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              {uploading.map((file) => (
                <div key={file.key} className="flex h-24 w-24 flex-col justify-center gap-2 rounded-md border p-2 text-[10px]">
                  <span className="line-clamp-2">{file.name}</span>
                  <Progress value={file.progress * 100} className="h-1" />
                </div>
              ))}
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-md border border-dashed text-xs text-muted-foreground hover:bg-muted"
              >
                <ImagePlus className="h-5 w-5" /> Add
              </button>
              <input
                ref={fileInput}
                type="file"
                multiple
                className="hidden"
                accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm,application/pdf"
                onChange={(event) => {
                  void addFiles(event.target.files);
                  event.target.value = "";
                }}
              />
            </div>
          </div>

          {destinationList.length ? (
            <div className="space-y-3">
              <Label>Platform settings</Label>
              {destinationList.map((destination) => (
                <DestinationOptions
                  key={destination.zernioAccountId}
                  destination={destination}
                  account={accounts.find((a) => a.zernioAccountId === destination.zernioAccountId)}
                  onChange={(patch, options) => updateDestination(destination.zernioAccountId, patch, options)}
                />
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">When</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {(["now", "scheduled"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setMode(option)}
                  className={cn(
                    "rounded-md border px-3 py-2 text-sm",
                    mode === option ? "border-primary bg-primary/10 font-medium text-primary" : "hover:bg-muted",
                  )}
                >
                  {option === "now" ? "Post now" : "Schedule"}
                </button>
              ))}
            </div>
            {mode === "scheduled" ? (
              <div className="space-y-1">
                <Label htmlFor="social-when">Date and time</Label>
                <Input id="social-when" type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
                <p className="text-xs text-muted-foreground">Your time zone: {browserTimeZone()}</p>
              </div>
            ) : null}
            {problems.length && (destinationList.length || content || media.length) ? (
              <Alert variant="destructive">
                <AlertDescription>
                  <ul className="list-disc space-y-1 pl-4 text-xs">
                    {problems.map((problem) => (
                      <li key={problem}>{problem}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            ) : null}
            <div className="flex flex-col gap-2">
              <Button disabled={busy || uploading.length > 0 || problems.length > 0} onClick={() => void submit(mode)}>
                {busy ? (
                  <LoaderCircle className="mr-1.5 h-4 w-4 animate-spin" />
                ) : mode === "now" ? (
                  <Send className="mr-1.5 h-4 w-4" />
                ) : (
                  <CalendarClock className="mr-1.5 h-4 w-4" />
                )}
                {mode === "now" ? "Publish now" : "Schedule post"}
              </Button>
              <Button variant="outline" disabled={busy || uploading.length > 0} onClick={() => void submit("draft")}>
                <Save className="mr-1.5 h-4 w-4" /> Save as draft
              </Button>
              {editPostId ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    reset();
                    onDone();
                  }}
                >
                  Cancel editing
                </Button>
              ) : null}
            </div>
          </CardContent>
        </Card>

        {destinationList.length ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Preview</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {destinationList.map((destination) => {
                const Icon = platformIcon(destination.platform);
                const account = accounts.find((a) => a.zernioAccountId === destination.zernioAccountId);
                return (
                  <div key={destination.zernioAccountId} className="rounded-lg border p-3">
                    <div className="mb-2 flex items-center gap-2 text-xs font-medium">
                      <Icon className={cn("h-4 w-4", platformColor(destination.platform))} />
                      {account?.displayName ?? platformLabel(destination.platform)}
                    </div>
                    <p className="line-clamp-6 whitespace-pre-wrap text-sm">{destinationText({ content }, destination) || "…"}</p>
                    {media[0] && (media[0].type === "image" || media[0].type === "gif") ? (
                      <img src={media[0].url} alt="" className="mt-2 max-h-40 w-full rounded object-cover" />
                    ) : null}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

function DestinationOptions({
  destination,
  account,
  onChange,
}: {
  destination: SocialDestination;
  account: SocialAccount | undefined;
  onChange: (patch: Partial<SocialDestination>, options?: Partial<SocialDestinationOptions>) => void;
}) {
  const Icon = platformIcon(destination.platform);
  const [customise, setCustomise] = useState(Boolean(destination.customContent));
  const o = destination.options;
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Icon className={cn("h-4 w-4", platformColor(destination.platform))} />
          {account?.displayName ?? platformLabel(destination.platform)}
        </div>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Own text
          <Switch
            checked={customise}
            onCheckedChange={(checked) => {
              setCustomise(checked);
              if (!checked) onChange({ customContent: undefined });
            }}
          />
        </label>
      </div>
      {customise ? (
        <Textarea
          rows={3}
          placeholder={`Text just for ${platformLabel(destination.platform)}`}
          value={destination.customContent ?? ""}
          onChange={(event) => onChange({ customContent: event.target.value })}
        />
      ) : null}
      {destination.platform === "tiktok" ? <TikTokOptions destination={destination} onChange={onChange} /> : null}
      {destination.platform === "youtube" ? (
        <div className="grid gap-2 sm:grid-cols-[1fr_160px]">
          <Input placeholder="Video title (required)" maxLength={100} value={o.youtubeTitle ?? ""} onChange={(e) => onChange({}, { youtubeTitle: e.target.value })} />
          <Select value={o.youtubeVisibility ?? "public"} onValueChange={(value) => onChange({}, { youtubeVisibility: value as "public" | "private" | "unlisted" })}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="public">Public</SelectItem>
              <SelectItem value="unlisted">Unlisted</SelectItem>
              <SelectItem value="private">Private</SelectItem>
            </SelectContent>
          </Select>
        </div>
      ) : null}
      {destination.platform === "instagram" ? (
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={Boolean(o.instagramStory)} onCheckedChange={(checked) => onChange({}, { instagramStory: checked })} />
          Post as a story
        </label>
      ) : null}
      {["facebook", "instagram", "linkedin", "threads", "youtube"].includes(destination.platform) ? (
        <Input
          placeholder="First comment (optional), e.g. a link"
          value={o.firstComment ?? ""}
          onChange={(e) => onChange({}, { firstComment: e.target.value })}
        />
      ) : null}
    </div>
  );
}

function TikTokOptions({
  destination,
  onChange,
}: {
  destination: SocialDestination;
  onChange: (patch: Partial<SocialDestination>, options?: Partial<SocialDestinationOptions>) => void;
}) {
  const getLimits = useAction(api.socialActions.getPublishingLimits);
  const [levels, setLevels] = useState<Array<{ value: string; label: string }> | null>(null);
  const o = destination.options;
  useEffect(() => {
    let cancelled = false;
    getLimits({ zernioAccountId: destination.zernioAccountId })
      .then((result) => !cancelled && setLevels(result.privacyLevels))
      .catch(() => !cancelled && setLevels([]));
    return () => {
      cancelled = true;
    };
  }, [destination.zernioAccountId, getLimits]);
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <Select value={o.tiktokPrivacy ?? ""} onValueChange={(value) => onChange({}, { tiktokPrivacy: value })}>
          <SelectTrigger>
            <SelectValue placeholder={levels === null ? "Loading…" : "Who can view?"} />
          </SelectTrigger>
          <SelectContent>
            {(levels ?? []).map((level) => (
              <SelectItem key={level.value} value={level.value}>
                {level.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={o.tiktokCommercial ?? "none"}
          onValueChange={(value) => onChange({}, { tiktokCommercial: value as "none" | "brand_organic" | "brand_content" })}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Not promotional</SelectItem>
            <SelectItem value="brand_organic">Promotes our own brand</SelectItem>
            <SelectItem value="brand_content">Paid partnership</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={o.tiktokAllowComment ?? true} onCheckedChange={(checked) => onChange({}, { tiktokAllowComment: checked === true })} />
        Allow comments
      </label>
      <label className="flex items-start gap-2 text-xs text-muted-foreground">
        <Checkbox className="mt-0.5" checked={Boolean(o.tiktokConsent)} onCheckedChange={(checked) => onChange({}, { tiktokConsent: checked === true })} />
        I've checked the content and agree to TikTok's Music Usage Confirmation and Branded Content Policy.
      </label>
    </div>
  );
}
