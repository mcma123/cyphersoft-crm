import { Link } from "@tanstack/react-router";
import { MapPin, UserSearch } from "lucide-react";
import { cn } from "@/lib/utils";

const tabClass = "inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium transition-colors";
const activeClass = "border-primary bg-primary text-primary-foreground";
const idleClass = "bg-background hover:bg-muted";

export function LeadHunterNav({ active }: { active: "b2b" | "maps" }) {
  return (
    <nav className="flex flex-wrap gap-2" aria-label="Lead Hunter tools">
      <Link to="/lead-hunter/b2b-lead-finder" className={cn(tabClass, active === "b2b" ? activeClass : idleClass)}>
        <UserSearch className="mr-2 h-4 w-4" />B2B Lead Finder
      </Link>
      <Link to="/lead-hunter/google-maps" className={cn(tabClass, active === "maps" ? activeClass : idleClass)}>
        <MapPin className="mr-2 h-4 w-4" />Google Maps Scraper
      </Link>
    </nav>
  );
}
