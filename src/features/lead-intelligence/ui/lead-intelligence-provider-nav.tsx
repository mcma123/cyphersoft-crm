import { Link } from "@tanstack/react-router";
import { BarChart3, Facebook } from "lucide-react";
import { cn } from "@/lib/utils";

const items = [
  { to: "/lead-intelligence/google-analytics", label: "Google Analytics", icon: BarChart3 },
  { to: "/lead-intelligence/meta-ads", label: "Meta Ads", icon: Facebook },
] as const;

export function LeadIntelligenceProviderNav({ active }: { active: "google" | "meta" }) {
  return (
    <nav className="flex flex-wrap gap-2" aria-label="Lead Intelligence providers">
      {items.map((item) => {
        const selected = active === (item.label === "Meta Ads" ? "meta" : "google");
        const Icon = item.icon;
        return (
          <Link
            key={item.to}
            to={item.to}
            className={cn(
              "inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium transition-colors",
              selected ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
            )}
          >
            <Icon className="mr-2 h-4 w-4" />{item.label}
          </Link>
        );
      })}
    </nav>
  );
}
