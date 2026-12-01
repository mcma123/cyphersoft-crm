import { Archive, Inbox } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ArchiveScope } from "../../convex/recordArchive.lib";

export type { ArchiveScope };

// Presentation-only Active / Archived switch shared by every list module.
export function ArchiveScopeToggle({
  value,
  onChange,
  className,
}: {
  value: ArchiveScope;
  onChange: (value: ArchiveScope) => void;
  className?: string;
}) {
  return (
    <Tabs value={value} onValueChange={(next) => onChange(next === "archived" ? "archived" : "active")}>
      <TabsList className={className}>
        <TabsTrigger value="active" className="gap-1.5">
          <Inbox className="h-3.5 w-3.5" />
          Active
        </TabsTrigger>
        <TabsTrigger value="archived" className="gap-1.5">
          <Archive className="h-3.5 w-3.5" />
          Archived
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
