// Small building blocks shared by the assistant's tool cards (tool-cards.tsx, module-tool-cards.tsx).
import { Link } from "@tanstack/react-router";
import { ExternalLink, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type Row = [label: string, value: unknown];
export type Obj = Record<string, unknown>;

export function asObj(value: unknown): Obj {
  return value && typeof value === "object" ? (value as Obj) : {};
}

export function str(value: unknown) {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

export function Rows({ rows }: { rows: Row[] }) {
  const visible = rows.filter(([, value]) => str(value).trim());
  return (
    <dl className="grid grid-cols-[96px_1fr] gap-x-3 gap-y-1 text-xs">
      {visible.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="break-words font-medium text-foreground">{str(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function CardShell({
  tone = "default",
  icon: Icon,
  title,
  children,
}: {
  tone?: "default" | "success" | "danger" | "muted";
  icon: LucideIcon;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "space-y-2 rounded-lg border p-3",
        tone === "default" && "border-primary/25 bg-primary/5",
        tone === "success" && "border-emerald-200 bg-emerald-50/70",
        tone === "danger" && "border-destructive/30 bg-destructive/5",
        tone === "muted" && "border-border bg-muted/40",
      )}
    >
      <div className="flex items-center gap-2 text-sm font-medium">
        <Icon
          className={cn(
            "h-4 w-4",
            tone === "success" && "text-emerald-600",
            tone === "danger" && "text-destructive",
            tone === "default" && "text-primary",
            tone === "muted" && "text-muted-foreground",
          )}
        />
        {title}
      </div>
      {children}
    </div>
  );
}

export function OpenLink({ to, label = "Open" }: { to: unknown; label?: string }) {
  const href = str(to);
  if (!href.startsWith("/")) return null;
  return (
    <Button asChild size="sm" variant="outline" className="h-7 gap-1 text-xs">
      <Link to={href as never}>
        {label} <ExternalLink className="h-3 w-3" />
      </Link>
    </Button>
  );
}
