import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AppShell } from "@/components/app-shell";
import { LayoutGrid, Table2, Filter, Plus } from "lucide-react";

export function ModulePlaceholder({
  title,
  description,
  icon: Icon,
  views = ["Table", "Kanban"],
}: {
  title: string;
  description: string;
  icon: LucideIcon;
  views?: string[];
}) {
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] px-6 py-6 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
              <p className="text-sm text-muted-foreground">{description}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="gap-1.5">
              <Filter className="h-3.5 w-3.5" /> Filter
            </Button>
            <Button size="sm" className="gap-1.5 bg-primary hover:bg-primary/90">
              <Plus className="h-3.5 w-3.5" /> New
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-1 border-b border-border">
          {views.map((v, i) => (
            <button
              key={v}
              className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition ${
                i === 0
                  ? "border-primary text-foreground font-medium"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {v === "Table" ? <Table2 className="h-3.5 w-3.5" /> : <LayoutGrid className="h-3.5 w-3.5" />}
              {v}
            </button>
          ))}
        </div>

        <Card className="border-dashed border-2 border-border bg-muted/30 p-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary mb-3">
            <Icon className="h-6 w-6" />
          </div>
          <h2 className="text-base font-semibold">{title} workspace</h2>
          <p className="mt-1 text-sm text-muted-foreground max-w-md mx-auto">
            This module is part of the design shell. Table, Kanban, detail pages,
            filters, and slide-over panels will be wired up next.
          </p>
          <Badge variant="outline" className="mt-3 text-[10px]">Coming next</Badge>
        </Card>
      </div>
    </AppShell>
  );
}