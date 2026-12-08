import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { PhoneLink } from "@/features/calling/ui/phone-link";
import {
  formatLeadReceived,
  leadFilterColumns,
  type LeadFilterColumn,
} from "@/features/leads/application/filter-leads";
import { formatProbability } from "../../../../convex/leadProbability.lib";
import { formatFollowUpOption } from "../../../../convex/leadFollowUp.lib";
import type { LeadListItem } from "./use-leads-page";

const statusColor: Record<string, string> = {
  New: "bg-slate-100 text-slate-700",
  Working: "bg-orange-100 text-orange-700",
  Qualified: "bg-emerald-100 text-emerald-700",
  Disqualified: "bg-red-100 text-red-700",
  Converted: "bg-sky-100 text-sky-700",
};

type LeadTableColumn = {
  key: LeadFilterColumn;
  label: string;
  cellClassName?: string;
  render: (lead: LeadListItem) => ReactNode;
};

const display = (value: string) => value || "-";

const renderers: Record<LeadFilterColumn, LeadTableColumn["render"]> = {
  leadOwner: (lead) => lead.leadOwner,
  firstName: (lead) => lead.firstName,
  lastName: (lead) => lead.lastName,
  contactName: (lead) => display(lead.contactName),
  company: (lead) => lead.company,
  title: (lead) => display(lead.title),
  phone: (lead) => <PhoneLink value={lead.phone} />,
  mobile: (lead) => <PhoneLink value={lead.mobile} />,
  email: (lead) => lead.email,
  leadSource: (lead) => lead.leadSource,
  receivedAt: (lead) => formatLeadReceived(lead.receivedAt),
  leadStatus: (lead) => (
    <Badge className={`pointer-events-none ${statusColor[lead.leadStatus] ?? "bg-muted"}`}>
      {lead.leadStatus}
    </Badge>
  ),
  region: (lead) => display(lead.region),
  probability: (lead) => formatProbability(lead.probability),
  nextFollowUp: (lead) => formatFollowUpOption(lead.nextFollowUp),
  annualRevenue: (lead) => `R ${lead.annualRevenue.toLocaleString("en-ZA")}`,
  rating: (lead) => display(lead.rating),
  description: (lead) => display(lead.description),
  firstContactDate: (lead) => display(lead.firstContactDate),
  lastContactDate: (lead) => display(lead.lastContactDate),
  numberOfTimesContacted: (lead) => lead.numberOfTimesContacted,
  organizationType: (lead) => display(lead.organizationType),
  dataSource: (lead) => display(lead.dataSource),
  leadConversionTime: (lead) => lead.leadConversionTime ?? "-",
  overallSalesDuration: (lead) => lead.overallSalesDuration ?? "-",
  lossReason: (lead) => display(lead.lossReason),
  tag: (lead) => display(lead.tag),
  productInterested: (lead) => display((lead.productsInterested?.length ? lead.productsInterested : [lead.productInterested]).filter(Boolean).join(", ")),
  emailFollowUp: (lead) => display(lead.emailFollowUp),
  whatsAppFollowUp: (lead) => display(lead.whatsAppFollowUp),
};

export const leadTableColumns: readonly LeadTableColumn[] = leadFilterColumns.map((column) => ({
  ...column,
  cellClassName:
    column.key === "company"
      ? "font-medium"
      : column.key === "description" || column.key === "lossReason"
        ? "max-w-72 truncate"
        : column.key === "receivedAt"
          ? "whitespace-nowrap tabular-nums"
          : undefined,
  render: renderers[column.key],
}));

/** Name columns rendered as links to the lead, so they can be opened in a new tab. */
export const leadLinkColumns: ReadonlySet<LeadFilterColumn> = new Set([
  "company",
  "firstName",
  "lastName",
  "contactName",
]);
