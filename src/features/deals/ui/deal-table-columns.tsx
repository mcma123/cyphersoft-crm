import type { ReactNode } from "react";
import { Calendar } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { formatCurrency } from "@/core/utils/money";
import {
  dealFilterColumns,
  type DealFilterColumn,
} from "@/features/deals/application/filter-deals";
import { dealStageLabel, type Deal } from "@/features/deals/domain/deal";

export function dealStatusBadgeClass(status: string) {
  if (status === "Closed Won") return "bg-emerald-100 text-emerald-700 hover:bg-emerald-100";
  if (status === "Closed Lost") return "bg-slate-200 text-slate-700 hover:bg-slate-200";
  if (status === "At Risk" || status === "Blocked") {
    return "bg-amber-100 text-amber-700 hover:bg-amber-100";
  }
  return "bg-sky-100 text-sky-700 hover:bg-sky-100";
}

type DealTableColumn = {
  key: DealFilterColumn;
  label: string;
  cellClassName?: string;
  render: (deal: Deal) => ReactNode;
};

const display = (value: string) => value || "-";

const renderers: Record<DealFilterColumn, DealTableColumn["render"]> = {
  name: (deal) => deal.name,
  account: (deal) => deal.account,
  region: (deal) => display(deal.region ?? ""),
  contactName: (deal) => display(deal.contactName),
  stage: (deal) => <Badge variant="outline">{dealStageLabel(deal.stage)}</Badge>,
  status: (deal) => <Badge className={dealStatusBadgeClass(deal.status)}>{deal.status}</Badge>,
  value: (deal) => formatCurrency(deal.value),
  probability: (deal) => (
    <div className="flex items-center gap-2">
      <Progress value={deal.probability} className="h-1.5 w-20" />
      <span className="text-xs">{deal.probability}%</span>
    </div>
  ),
  closeDate: (deal) => (
    <span className="flex items-center gap-1">
      <Calendar className="h-3 w-3" />
      {deal.closeDate || "Not set"}
    </span>
  ),
  owner: (deal) => deal.owner,
  leadSource: (deal) => display(deal.leadSource),
  // Keyed lastContactedAt for saved views; shows the latest update to the Deal or its Lead.
  lastContactedAt: (deal) =>
    deal.lastActivityAt ? new Date(deal.lastActivityAt).toLocaleString("en-ZA") : "-",
  lossReason: (deal) => display(deal.lossReason),
  tag: (deal) => display(deal.tag),
  description: (deal) => display(deal.description),
};

export const dealTableColumns: readonly DealTableColumn[] = dealFilterColumns.map((column) => ({
  ...column,
  cellClassName:
    column.key === "name"
      ? "font-medium"
      : column.key === "value"
        ? "font-semibold text-primary"
        : column.key === "closeDate" || column.key === "lastContactedAt"
          ? "whitespace-nowrap text-sm text-muted-foreground"
          : column.key === "contactName" || column.key === "lossReason"
            ? "max-w-44 truncate text-sm"
            : column.key === "description"
              ? "max-w-80 truncate text-sm text-muted-foreground"
              : "text-sm",
  render: renderers[column.key],
}));
