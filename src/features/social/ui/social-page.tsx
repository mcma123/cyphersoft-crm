import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useAction, useQuery } from "convex/react";
import { AlertTriangle, Megaphone } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/lib/use-session";
import { AccountsPanel } from "./accounts-panel";
import { ComposePanel } from "./compose-panel";
import { PostsPanel } from "./posts-panel";

export type SocialTab = "compose" | "posts" | "accounts";

export function SocialPage({ tab, editPostId }: { tab: SocialTab; editPostId: string | null }) {
  const { can, isLoading } = useSession();
  const allowed = can("social", "view");
  const navigate = useNavigate();
  const overview = useQuery(api.social.getSocialOverview, allowed ? {} : "skip");
  const syncAccounts = useAction(api.socialActions.syncAccounts);

  // Pick up accounts connected or changed in Zernio since the last visit.
  useEffect(() => {
    if (allowed && overview?.zernioConfigured) void syncAccounts({}).catch(() => undefined);
  }, [allowed, overview?.zernioConfigured, syncAccounts]);

  if (!allowed && !isLoading) return <NoAccess moduleName="Social Media" />;

  const go = (next: SocialTab, edit?: Id<"social_posts"> | null) =>
    void navigate({ to: "/social", search: { tab: next, ...(edit ? { edit } : {}) } });

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1500px] space-y-5 px-4 py-6 md:px-6">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Megaphone className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Social Media</h1>
            <p className="text-sm text-muted-foreground">
              Write, schedule and publish posts to LinkedIn, Facebook, Instagram, TikTok, YouTube, X and more, from one
              place.
            </p>
          </div>
        </div>

        {overview && !overview.zernioConfigured ? (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Zernio isn't set up</AlertTitle>
            <AlertDescription>An administrator needs to add the ZERNIO_API_KEY on the server.</AlertDescription>
          </Alert>
        ) : null}

        <Tabs value={tab} onValueChange={(value) => go(value as SocialTab)}>
          <TabsList>
            <TabsTrigger value="compose" data-assistant-target="social-create">{editPostId ? "Edit post" : "Create"}</TabsTrigger>
            <TabsTrigger value="posts">Posts &amp; calendar</TabsTrigger>
            <TabsTrigger value="accounts" data-assistant-target="social-accounts">Accounts</TabsTrigger>
          </TabsList>
          <TabsContent value="compose" className="mt-4">
            {overview ? (
              <ComposePanel
                key={editPostId ?? "new"}
                accounts={overview.accounts}
                editPostId={editPostId as Id<"social_posts"> | null}
                onDone={() => go("posts")}
              />
            ) : null}
          </TabsContent>
          <TabsContent value="posts" className="mt-4">
            <PostsPanel onEdit={(postId) => go("compose", postId)} />
          </TabsContent>
          <TabsContent value="accounts" className="mt-4">
            {overview ? (
              <AccountsPanel
                accounts={overview.accounts}
                canManage={overview.canManageAccounts}
                statusUpdatesOn={overview.statusUpdatesOn}
              />
            ) : null}
          </TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
}
