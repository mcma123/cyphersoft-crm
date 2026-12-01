import { AlertTriangle, CheckCircle2, Network, ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EntityFormDialog } from "@/components/entity-form-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useOrganogramPage } from "./use-organogram-page";

function influenceColor(value: string | null) {
  switch (value) {
    case "Critical":
      return "border-primary bg-primary/5";
    case "High":
      return "border-orange-300 bg-orange-50";
    case "Medium":
      return "border-amber-300 bg-amber-50";
    default:
      return "border-slate-200 bg-white";
  }
}

function stanceIcon(role: string | null) {
  if (role === "Gatekeeper") {
    return <ShieldAlert className="h-3.5 w-3.5 text-orange-600" />;
  }

  if (role === "Final decision maker" || role === "Finance approver") {
    return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />;
  }

  return null;
}

function getInitials(value: string) {
  return value
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function formatOptional(value: string | null | undefined) {
  return value && value.trim() ? value : "-";
}

export function OrganogramPage() {
  const page = useOrganogramPage();

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1500px] space-y-4 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Network className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Decision Organogram</h1>
              <p className="text-sm text-muted-foreground">
                Map out who decides, who influences and who blocks the sale per organization.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Select value={page.organizationId} onValueChange={page.setOrganizationId}>
              <SelectTrigger className="h-9 w-72"><SelectValue placeholder="Select an organization" /></SelectTrigger>
              <SelectContent>
                {page.organizationOptions.map((organization) => <SelectItem key={organization.id} value={organization.id}>{organization.name}</SelectItem>)}
              </SelectContent>
            </Select>
            {page.canEdit && page.organizationId ? (
              <EntityFormDialog
                title="Decision process"
                description="Create or overwrite the organogram decision-process record for the selected organization."
                triggerLabel="Update process"
                successDescription="Saved to the organogram backend."
                onSubmit={page.handleUpsertDecisionProcess}
                fields={[
                  { name: "initiator", label: "Initiates need", required: true },
                  { name: "evaluator", label: "Evaluates", required: true },
                  { name: "budgetOwner", label: "Budget owner", required: true },
                  { name: "signOff", label: "Signs off", required: true },
                  { name: "influencer", label: "Key influencer", required: true },
                  { name: "expectedDecisionAt", label: "Expected decision date", type: "date" },
                  { name: "process", label: "Procurement process", type: "textarea", required: true },
                  { name: "risks", label: "Risks / blockers", type: "textarea" },
                ]}
              />
            ) : null}
          </div>
        </div>

        {!page.canView && !page.isSessionLoading ? (
          <Card className="p-6 text-sm text-muted-foreground">
            You do not have permission to view organogram data.
          </Card>
        ) : null}

        {page.organogram ? (
          <>
            <Card className="p-5">
              <div className="mb-4 flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-semibold">{page.organogram.organization.name}</h2>
                  <p className="text-xs text-muted-foreground">
                    {page.organogram.organization.type} - {page.organogram.organization.region} -{" "}
                    {page.organogram.organization.employeeCount.toLocaleString()} employees
                  </p>
                </div>
                <Badge variant="outline">Owner: {page.organogram.organization.ownerName}</Badge>
              </div>

              <div className="space-y-5">
                {page.organogram.buckets.map((bucket) => (
                  <div key={bucket.label}>
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {bucket.label}
                    </div>
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                      {bucket.contacts.map((contact) => (
                        <div key={contact.id} className={`rounded-lg border-2 p-3 ${influenceColor(contact.influenceLevel)}`}>
                          <div className="flex items-start gap-2.5">
                            <Avatar className="h-9 w-9">
                              <AvatarFallback className="bg-primary text-xs text-primary-foreground">
                                {getInitials(contact.fullName)}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1 text-sm font-medium">
                                {contact.fullName} {stanceIcon(contact.decisionRole)}
                              </div>
                              <div className="text-xs text-muted-foreground">{contact.position}</div>
                            </div>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1">
                            <Badge variant="secondary" className="text-[10px]">{contact.decisionRole ?? "Stakeholder"}</Badge>
                            <Badge variant="outline" className="text-[10px]">Influence: {contact.influenceLevel ?? "Unrated"}</Badge>
                          </div>
                          {contact.department ? <p className="mt-2 text-[11px] text-muted-foreground">{contact.department}</p> : null}
                          {contact.notes ? <p className="mt-2 line-clamp-2 text-[11px] text-muted-foreground">{contact.notes}</p> : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            {page.organogram.process ? (
              <Card className="p-5">
                <h3 className="mb-3 font-semibold">Decision process flow</h3>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <FlowNode label="Initiates" value={page.organogram.process.initiator} />
                  <Arrow />
                  <FlowNode label="Evaluates" value={page.organogram.process.evaluator} />
                  <Arrow />
                  <FlowNode label="Budget" value={page.organogram.process.budgetOwner} />
                  <Arrow />
                  <FlowNode label="Signs off" value={page.organogram.process.signOff} accent />
                </div>

                <div className="mt-5 grid gap-4 md:grid-cols-2">
                  <div className="rounded-md bg-secondary/40 p-3">
                    <div className="mb-1 text-xs text-muted-foreground">Key influencer</div>
                    <p className="text-sm">{page.organogram.process.influencer}</p>
                  </div>
                  <div className="rounded-md bg-secondary/40 p-3">
                    <div className="mb-1 text-xs text-muted-foreground">Expected decision date</div>
                    <p className="text-sm font-medium">{formatOptional(page.organogram.process.expectedDecisionAt)}</p>
                  </div>
                  <div className="rounded-md bg-secondary/40 p-3 md:col-span-2">
                    <div className="mb-1 text-xs text-muted-foreground">Procurement process</div>
                    <p className="text-sm">{page.organogram.process.process}</p>
                  </div>
                  <div className="rounded-md border border-orange-200 bg-orange-50 p-3 md:col-span-2">
                    <div className="mb-1 flex items-center gap-1 text-xs text-orange-700">
                      <AlertTriangle className="h-3.5 w-3.5" /> Risks / blockers
                    </div>
                    <p className="text-sm text-orange-900">{formatOptional(page.organogram.process.risks)}</p>
                  </div>
                </div>
              </Card>
            ) : (
              <Card className="p-5 text-sm text-muted-foreground">
                No decision process is recorded for this organization yet.
              </Card>
            )}
          </>
        ) : page.canView ? (
          <Card className="p-6 text-sm text-muted-foreground">Loading organogram...</Card>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded border-2 border-primary bg-primary/5" /> Critical influence
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded border-2 border-orange-300 bg-orange-50" /> High
          </span>
          <span className="flex items-center gap-1"><CheckCircle2 className="h-3 w-3 text-emerald-600" /> Approver / signer</span>
          <span className="flex items-center gap-1"><ShieldAlert className="h-3 w-3 text-orange-600" /> Gatekeeper</span>
        </div>
      </div>
    </AppShell>
  );
}

function FlowNode({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className={`rounded-md border px-3 py-2 ${accent ? "border-primary bg-primary text-primary-foreground" : "bg-card"}`}>
      <div className={`text-[10px] uppercase tracking-wide ${accent ? "opacity-80" : "text-muted-foreground"}`}>{label}</div>
      <div className="text-sm font-medium">{value}</div>
    </div>
  );
}

function Arrow() {
  return <span className="text-muted-foreground">-&gt;</span>;
}
