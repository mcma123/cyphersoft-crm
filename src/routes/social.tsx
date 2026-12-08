import { createFileRoute } from "@tanstack/react-router";
import { SocialPage, type SocialTab } from "@/features/social/ui/social-page";

const TABS: SocialTab[] = ["compose", "posts", "accounts"];

export const Route = createFileRoute("/social")({
  head: () => ({ meta: [{ title: "Social Media - Cyphersoft CRM" }] }),
  validateSearch: (search: Record<string, unknown>): { tab?: SocialTab; edit?: string } => ({
    ...(typeof search.tab === "string" && TABS.includes(search.tab as SocialTab) ? { tab: search.tab as SocialTab } : {}),
    ...(typeof search.edit === "string" && search.edit ? { edit: search.edit } : {}),
  }),
  component: SocialRoute,
});

function SocialRoute() {
  const { tab, edit } = Route.useSearch();
  return <SocialPage tab={tab ?? "compose"} editPostId={edit ?? null} />;
}
