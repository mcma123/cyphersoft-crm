import { useEffect, useMemo, useState } from "react";
import { useAction, usePaginatedQuery, useQuery } from "convex/react";
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  LoaderCircle,
  Pencil,
  RefreshCw,
  RotateCcw,
  Trash2,
  XCircle,
} from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  STATUS_CLASSES,
  STATUS_LABELS,
  formatPostTime,
  platformColor,
  platformIcon,
  platformLabel,
  type SocialPost,
} from "./social-format";
import { socialError, useSocialPostActions } from "./use-social";

type StatusFilter = "all" | SocialPost["status"];

export function PostsPanel({ onEdit }: { onEdit: (postId: Id<"social_posts">) => void }) {
  const [view, setView] = useState<"list" | "calendar">("list");
  const [status, setStatus] = useState<StatusFilter>("all");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={view} onValueChange={(value) => setView(value as "list" | "calendar")}>
          <TabsList>
            <TabsTrigger value="list">List</TabsTrigger>
            <TabsTrigger value="calendar">Calendar</TabsTrigger>
          </TabsList>
        </Tabs>
        {view === "list" ? (
          <Select value={status} onValueChange={(value) => setStatus(value as StatusFilter)}>
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All posts</SelectItem>
              {(Object.keys(STATUS_LABELS) as Array<SocialPost["status"]>)
                .filter((key) => key !== "pending_approval")
                .map((key) => (
                  <SelectItem key={key} value={key}>
                    {STATUS_LABELS[key]}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>
      {view === "list" ? <PostList status={status} onEdit={onEdit} /> : <PostCalendar onEdit={onEdit} />}
    </div>
  );
}

function PostList({ status, onEdit }: { status: StatusFilter; onEdit: (postId: Id<"social_posts">) => void }) {
  const list = usePaginatedQuery(api.social.listPosts, status === "all" ? {} : { status }, { initialNumItems: 20 });
  return (
    <div className="space-y-3">
      {list.results.map((post) => (
        <PostCard key={post._id} post={post} onEdit={onEdit} />
      ))}
      {list.status === "LoadingFirstPage" ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          <LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" /> Loading posts…
        </p>
      ) : list.results.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">No posts here yet.</CardContent>
        </Card>
      ) : null}
      {list.status === "CanLoadMore" || list.status === "LoadingMore" ? (
        <div className="flex justify-center">
          <Button variant="outline" disabled={list.status === "LoadingMore"} onClick={() => list.loadMore(20)}>
            Load more
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function PostCard({ post, onEdit }: { post: SocialPost; onEdit: (postId: Id<"social_posts">) => void }) {
  const actions = useSocialPostActions();
  const [busy, setBusy] = useState(false);
  const [metricsOpen, setMetricsOpen] = useState(false);
  const editable = post.status === "draft" || post.status === "scheduled" || post.status === "cancelled" || (post.status === "failed" && !post.zernioPostId);
  const run = async (work: () => Promise<boolean>) => {
    setBusy(true);
    await work();
    setBusy(false);
  };
  const firstImage = post.media.find((item) => item.type === "image" || item.type === "gif");

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 gap-3">
            {firstImage ? <img src={firstImage.url} alt="" className="h-16 w-16 shrink-0 rounded object-cover" /> : null}
            <div className="min-w-0">
              <p className="line-clamp-3 whitespace-pre-wrap text-sm">{post.content || <span className="text-muted-foreground">(media only)</span>}</p>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>
                  {post.status === "scheduled" ? "Scheduled for " : post.status === "draft" ? "Saved " : ""}
                  {formatPostTime(post.sortAt)}
                </span>
                <span>· {post.createdByName}</span>
                {post.media.length ? <span>· {post.media.length} file{post.media.length === 1 ? "" : "s"}</span> : null}
              </div>
            </div>
          </div>
          <Badge className={cn("pointer-events-none", STATUS_CLASSES[post.status])}>{STATUS_LABELS[post.status]}</Badge>
        </div>

        <div className="flex flex-wrap gap-2">
          {post.destinations.map((destination) => {
            const Icon = platformIcon(destination.platform);
            const result = post.results.find((r) => r.zernioAccountId === destination.zernioAccountId);
            return (
              <div
                key={destination.zernioAccountId}
                className={cn("flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs", result?.error && "border-destructive/50")}
                title={result?.error ?? result?.status ?? ""}
              >
                <Icon className={cn("h-3.5 w-3.5", platformColor(destination.platform))} />
                {platformLabel(destination.platform)}
                {result?.url ? (
                  <a href={result.url} target="_blank" rel="noreferrer" className="text-primary" aria-label="Open live post">
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
              </div>
            );
          })}
        </div>
        {post.lastError ? <p className="text-xs text-destructive">{post.lastError}</p> : null}

        <div className="flex flex-wrap gap-1">
          {editable ? (
            <Button size="sm" variant="ghost" onClick={() => onEdit(post._id)}>
              <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => actions.duplicate(post._id))}>
            <Copy className="mr-1 h-3.5 w-3.5" /> Duplicate
          </Button>
          {post.status === "scheduled" ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => actions.cancel(post._id))}>
              <XCircle className="mr-1 h-3.5 w-3.5" /> Cancel
            </Button>
          ) : null}
          {(post.status === "failed" || post.status === "partial") && post.zernioPostId ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => actions.retry(post._id))}>
              <RotateCcw className="mr-1 h-3.5 w-3.5" /> Retry failed
            </Button>
          ) : null}
          {post.zernioPostId && (post.status === "publishing" || post.status === "scheduled") ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => actions.refresh(post._id))}>
              <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh status
            </Button>
          ) : null}
          {post.status === "published" || post.status === "partial" ? (
            <Button size="sm" variant="ghost" onClick={() => setMetricsOpen(true)}>
              <BarChart3 className="mr-1 h-3.5 w-3.5" /> Performance
            </Button>
          ) : null}
          {post.status === "draft" || post.status === "cancelled" || (post.status === "failed" && !post.zernioPostId) ? (
            <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => void run(() => actions.remove(post._id))}>
              <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
            </Button>
          ) : null}
        </div>
      </CardContent>
      {metricsOpen ? <MetricsDialog postId={post._id} onClose={() => setMetricsOpen(false)} /> : null}
    </Card>
  );
}

function MetricsDialog({ postId, onClose }: { postId: Id<"social_posts">; onClose: () => void }) {
  const fetchMetrics = useAction(api.socialActions.fetchPostMetrics);
  const [state, setState] = useState<{ rows?: Array<{ label: string; value: number }>; error?: string }>({});
  useEffect(() => {
    fetchMetrics({ postId })
      .then((rows) => setState({ rows }))
      .catch((error) => setState({ error: socialError(error, "Couldn't load the numbers.") }));
  }, [fetchMetrics, postId]);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Performance</DialogTitle>
        </DialogHeader>
        {state.error ? (
          <p className="text-sm text-destructive">{state.error}</p>
        ) : !state.rows ? (
          <p className="text-sm text-muted-foreground">
            <LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" /> Loading…
          </p>
        ) : state.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No numbers yet. Platforms can take a few hours to report them.</p>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {state.rows.map((row) => (
              <div key={row.label} className="rounded-md border p-3">
                <div className="text-xs capitalize text-muted-foreground">{row.label.replace(/([A-Z])/g, " $1")}</div>
                <div className="text-xl font-semibold tabular-nums">{row.value.toLocaleString("en-ZA")}</div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function PostCalendar({ onEdit }: { onEdit: (postId: Id<"social_posts">) => void }) {
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const from = new Date(month.getFullYear(), month.getMonth(), 1).getTime();
  const to = new Date(month.getFullYear(), month.getMonth() + 1, 1).getTime();
  const posts = useQuery(api.social.listCalendar, { from, to });
  const dayKey = (ms: number) => new Date(ms).toDateString();
  const byDay = useMemo(() => {
    const map = new Map<string, SocialPost[]>();
    for (const post of posts ?? []) map.set(dayKey(post.sortAt), [...(map.get(dayKey(post.sortAt)) ?? []), post]);
    return map;
  }, [posts]);
  // Weeks start on Monday.
  const leading = (month.getDay() + 6) % 7;
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = [...Array(leading).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))];
  const selected = selectedDay ? (byDay.get(selectedDay) ?? []) : [];

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <div className="font-medium">{month.toLocaleDateString("en-ZA", { month: "long", year: "numeric" })}</div>
            <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
            {cells.map((date, index) => {
              if (!date) return <div key={`blank-${index}`} />;
              const key = date.toDateString();
              const items = byDay.get(key) ?? [];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedDay(key)}
                  className={cn(
                    "min-h-20 rounded-md border p-1 text-left align-top transition-colors hover:bg-muted",
                    selectedDay === key && "border-primary",
                  )}
                >
                  <div className="text-xs font-medium text-foreground">{date.getDate()}</div>
                  <div className="mt-1 space-y-0.5">
                    {items.slice(0, 3).map((post) => (
                      <div key={post._id} className={cn("truncate rounded px-1 text-[10px]", STATUS_CLASSES[post.status])}>
                        {new Date(post.sortAt).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", hour12: false })}{" "}
                        {post.content.slice(0, 30) || "Media"}
                      </div>
                    ))}
                    {items.length > 3 ? <div className="text-[10px]">+{items.length - 3} more</div> : null}
                  </div>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>
      {selectedDay ? (
        <div className="space-y-3">
          <div className="text-sm font-medium">{new Date(selectedDay).toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long" })}</div>
          {selected.length ? selected.map((post) => <PostCard key={post._id} post={post} onEdit={onEdit} />) : (
            <p className="text-sm text-muted-foreground">Nothing on this day.</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
