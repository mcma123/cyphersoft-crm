import { Link } from "@tanstack/react-router";
import { Globe, UserSearch } from "lucide-react";
import { cn } from "@/lib/utils";

const tabClass = "inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium transition-colors";

export function LeadHunterNav({ active }: { active: "b2b" }) {
  return (
    <nav className="flex flex-wrap gap-2" aria-label="Lead Hunter tools">
      <Link
        to="/lead-hunter/b2b-lead-finder"
        className={cn(tabClass, active === "b2b" ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted")}
      >
        <UserSearch className="mr-2 h-4 w-4" />B2B Lead Finder
      </Link>
      <span
        className={cn(tabClass, "cursor-not-allowed bg-background text-muted-foreground opacity-70")}
        title="Coming soon: scrape businesses from Google"
        aria-disabled="true"
      >
        <Globe className="mr-2 h-4 w-4" />Google Scraper
        <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide">Soon</span>
      </span>
    </nav>
  );
}
