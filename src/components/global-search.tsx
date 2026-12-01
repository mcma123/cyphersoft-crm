import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import {
  Building2,
  FileText,
  Handshake,
  ListChecks,
  Loader2,
  Package,
  Presentation,
  Receipt,
  Search,
  Target,
  Truck,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { api } from "../../convex/_generated/api";
import { globalSearchDestination, type GlobalSearchResult as SearchResult } from "./global-search-navigation";

type GroupKey =
  | "leads"
  | "deals"
  | "organizations"
  | "contacts"
  | "quotes"
  | "invoices"
  | "deliveryNotes"
  | "tasks"
  | "demos"
  | "products"
  | "accounts";

// Groups the server returned for this user, in display order (others come back empty).
const groupDetails: Array<{ key: GroupKey; label: string; icon: LucideIcon }> = [
  { key: "leads", label: "Leads", icon: Target },
  { key: "deals", label: "Deals", icon: Handshake },
  { key: "organizations", label: "Organizations", icon: Building2 },
  { key: "contacts", label: "Contacts", icon: Users },
  { key: "quotes", label: "Quotes", icon: FileText },
  { key: "invoices", label: "Invoices", icon: Receipt },
  { key: "deliveryNotes", label: "Delivery notes", icon: Truck },
  { key: "tasks", label: "Tasks", icon: ListChecks },
  { key: "demos", label: "Demos", icon: Presentation },
  { key: "products", label: "Products", icon: Package },
  { key: "accounts", label: "Accounts", icon: Building2 },
];

export function GlobalSearch({ enabled }: { enabled: boolean }) {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const debouncedQuery = useDebouncedValue(query.trim());
  const shouldSearch = enabled && debouncedQuery.length >= 2;
  const results = useQuery(
    api.globalSearch.search,
    shouldSearch ? { query: debouncedQuery } : "skip",
  );
  const groups = useMemo(
    () =>
      groupDetails.map((group) => ({
        ...group,
        items: (results?.[group.key] ?? []) as SearchResult[],
      })),
    [results],
  );
  const flatResults = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const isLoading = shouldSearch && results === undefined;

  useEffect(() => setActiveIndex(0), [debouncedQuery, results]);

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  function selectResult(result: SearchResult) {
    setQuery("");
    setIsOpen(false);
    // Each module's deep-link param opens the record (global-search-navigation.ts).
    void navigate(globalSearchDestination(result) as never);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setIsOpen(false);
      return;
    }
    if (!flatResults.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((current) => (current + 1) % flatResults.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((current) => (current - 1 + flatResults.length) % flatResults.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      selectResult(flatResults[activeIndex] ?? flatResults[0]);
    }
  }

  const showPanel = isOpen && query.trim().length >= 2;
  let resultIndex = -1;

  return (
    <div ref={containerRef} className="relative mx-auto w-full max-w-2xl">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={query}
        onChange={(event) => {
          setQuery(event.target.value.slice(0, 100));
          setIsOpen(true);
        }}
        onFocus={() => setIsOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder="Search the CRM: leads, organizations, quotes, invoices, tasks…"
        aria-label="Search the CRM"
        aria-expanded={showPanel}
        aria-controls="global-search-results"
        aria-autocomplete="list"
        className="h-9 w-full rounded-full border-border bg-muted/50 pl-9 pr-9 focus-visible:bg-card"
      />
      {query ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2"
          onClick={() => {
            setQuery("");
            setIsOpen(false);
          }}
          aria-label="Clear global search"
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      ) : null}
      {showPanel ? (
        <div
          id="global-search-results"
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+0.5rem)] z-50 max-h-[min(70vh,32rem)] overflow-y-auto rounded-lg border bg-popover p-2 text-popover-foreground shadow-xl"
        >
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 px-3 py-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Searching…
            </div>
          ) : flatResults.length === 0 ? (
            <div className="px-3 py-8 text-center text-sm text-muted-foreground">
              Nothing in the CRM matches that.
            </div>
          ) : (
            groups.map((group) => {
              if (!group.items.length) return null;
              const Icon = group.icon;
              return (
                <section key={group.key} className="not-last:mb-2">
                  <div className="flex items-center gap-2 px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <Icon className="h-3.5 w-3.5" /> {group.label}
                  </div>
                  {group.items.map((result) => {
                    resultIndex += 1;
                    const currentIndex = resultIndex;
                    return (
                      <button
                        key={`${result.type}-${result.id}`}
                        type="button"
                        role="option"
                        aria-selected={activeIndex === currentIndex}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-md px-3 py-2 text-left transition-colors",
                          activeIndex === currentIndex ? "bg-accent" : "hover:bg-accent/70",
                        )}
                        onMouseEnter={() => setActiveIndex(currentIndex)}
                        onClick={() => selectResult(result)}
                      >
                        <Icon className="h-4 w-4 shrink-0 text-primary" />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{result.title}</span>
                          {result.subtitle ? (
                            <span className="block truncate text-xs text-muted-foreground">
                              {result.subtitle}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    );
                  })}
                </section>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
