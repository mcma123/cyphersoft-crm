import { isManualProbabilityChoice } from "../../../../convex/proformaRule.lib";
import { EmailBodyEditor, EmailBodyPreview, type EmailBodyEditorHandle } from "@/components/email-body-editor";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Crosshair,
  FileCheck2,
  Pencil,
  FileText,
  Import,
  Loader2,
  Mail,
  MailCheck,
  MailX,
  MessageSquareText,
  Plus,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { isSalesperson as isSalespersonProfile } from "../../../../convex/quoteReview.lib";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  FORECAST_LOST_STAGE,
  FORECAST_PROBABILITIES,
  FORECAST_STAGE,
  FORECAST_TEMPLATE_VARIABLES,
  daysSince,
  formatZar,
  type ForecastProbability,
} from "../domain/forecast";
import { ForecastDashboard } from "./forecast-dashboard";
import { formatLastActivity } from "../domain/last-activity";
import { useForecastPage } from "./use-forecast-page";
import { useSession } from "@/lib/use-session";
import { SortMenu } from "@/components/sort-menu";
import { useLinkedDealQuotes } from "@/features/deals/ui/use-linked-deal-quotes";
import { DealQuotePickerDialog } from "@/features/deals/ui/deal-quote-picker-dialog";
import { LossReasonSelect } from "@/features/deals/ui/loss-reason-select";
import {
  resolveDealQuoteAction,
  type DealQuoteLink,
  linkedDocumentLabel,
  linkedDocumentNumber,
  viewLinkedDocumentsLabel,
} from "@/features/deals/application/deal-quote-links";
import { QuotePreviewDialog } from "@/features/quotes/ui/quote-preview-dialog";

function formatDate(value: string | null | undefined) {
  if (!value) return "Never";
  return new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium" }).format(new Date(value));
}

function friendlyError(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export function ForecastPage() {
  const [moduleView, setModuleView] = useState<"forecast" | "campaigns">("forecast");
  const page = useForecastPage(moduleView === "campaigns");
  const { setImportTab, setIsImportOpen } = page;
  // Linked quotes open inline over Campaigns (Quotes authorization applies).
  const { can } = useSession();
  const linkedQuotes = useLinkedDealQuotes(moduleView === "campaigns" && can("quotes"));
  const [previewQuoteId, setPreviewQuoteId] = useState<string | null>(null);
  const [quotePicker, setQuotePicker] = useState<{ name: string; quotes: DealQuoteLink[] } | null>(null);
  const quotesFor = (dealId: string) => linkedQuotes.byDealId.get(dealId) ?? [];
  const viewOpportunityQuotes = (dealId: string, name: string) => {
    const action = resolveDealQuoteAction(quotesFor(dealId));
    if (action.kind === "direct") setPreviewQuoteId(action.quote.id);
    else if (action.kind === "choose") setQuotePicker({ name, quotes: action.quotes });
  };
  const [templateManagerOpen, setTemplateManagerOpen] = useState(false);
  const [removalDialog, setRemovalDialog] = useState<"selected" | "allImported" | null>(null);
  const [approvalDialogOpen, setApprovalDialogOpen] = useState(false);
  const [lossReasonDialogOpen, setLossReasonDialogOpen] = useState(false);
  const [bulkLossReason, setBulkLossReason] = useState("");
  const [initialSourceId, setInitialSourceId] = useState<string | null>(null);
  const [emailAudienceDialog, setEmailAudienceDialog] = useState<
    "eligible" | "unsubscribed" | null
  >(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const source = params.get("importSource");
    const sourceId = params.get("sourceId");
    if ((source === "lead" || source === "contact") && sourceId) {
      setModuleView("campaigns");
      setImportTab(source);
      setInitialSourceId(sourceId);
      setIsImportOpen(true);
      window.history.replaceState({}, "", "/forecast");
    }
  }, [setImportTab, setIsImportOpen]);

  if (page.isSessionLoading) {
    return (
      <AppShell>
        <div className="mx-auto max-w-[1500px] p-6">
          <Card className="p-8 text-sm text-muted-foreground">Loading Forecast workspace…</Card>
        </div>
      </AppShell>
    );
  }
  if (!page.canView) return <NoAccess moduleName="Forecast" />;
  if (moduleView === "campaigns" && !page.workspace) {
    return (
      <AppShell>
        <div className="mx-auto max-w-[1500px] p-6">
          <Card className="p-8 text-sm text-muted-foreground">Loading Forecast workspace…</Card>
        </div>
      </AppShell>
    );
  }

  const summary = page.campaignTotals?.opportunitySummary ?? page.workspace?.opportunitySummary ?? {
    totalCount: 0,
    rawValue: 0,
    weightedValue: 0,
  };
  const visibleAllSelected =
    page.opportunities.length > 0 &&
    page.opportunities.every((item) => page.selectedIds.has(item.id));

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1500px] space-y-5 px-4 py-5 lg:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Crosshair className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight">Forecast</h1>
                {!page.canEdit ? <Badge variant="outline">Read-only</Badge> : null}
              </div>
              <p className="text-sm text-muted-foreground">
                Move opportunities from first contact to confirmed revenue and keep every follow-up
                visible.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 border-b border-border">
          <button
            onClick={() => setModuleView("forecast")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition ${
              moduleView === "forecast"
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" /> Forecast
          </button>
          <button
            onClick={() => setModuleView("campaigns")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition ${
              moduleView === "campaigns"
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <Mail className="h-3.5 w-3.5" /> Campaigns
          </button>
        </div>

        {moduleView === "forecast" ? (
          <ForecastDashboard active={moduleView === "forecast"} />
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">Campaigns</h2>
                <p className="text-sm text-muted-foreground">
                  Manage forecast opportunities, follow-ups, and email campaigns.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {page.workspace!.viewer.canManageTemplates ? (
                  <Button variant="outline" onClick={() => setTemplateManagerOpen(true)}>
                    <Settings2 className="mr-2 h-4 w-4" />
                    Email templates
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  onClick={() => {
                    setInitialSourceId(null);
                    page.setIsImportOpen(true);
                  }}
                  disabled={!page.workspace!.viewer.canEdit}
                >
                  <Import className="mr-2 h-4 w-4" />
                  Import
                </Button>
                <Button
                  onClick={() => page.setCampaignOpen(true)}
                  disabled={!page.workspace!.viewer.canEdit || page.selectedIds.size === 0}
                >
                  <Send className="mr-2 h-4 w-4" />
                  Email selected ({page.selectedIds.size})
                </Button>
                {page.workspace!.viewer.canEdit &&
                isSalespersonProfile(page.workspace!.viewer.profileKey) ? (
                  <Button
                    variant="outline"
                    onClick={() => setApprovalDialogOpen(true)}
                    disabled={page.selectedIds.size === 0 || page.approvalBusy}
                    data-testid="forecast-send-for-approval"
                  >
                    <FileCheck2 className="mr-2 h-4 w-4" />
                    Send for approval ({page.selectedIds.size})
                  </Button>
                ) : null}
                {page.workspace!.viewer.canEdit && page.filters.stage === "lost" ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setBulkLossReason("");
                      setLossReasonDialogOpen(true);
                    }}
                    disabled={page.selectedIds.size === 0 || page.lossReasonBusy}
                    data-testid="forecast-set-loss-reason"
                  >
                    <Pencil className="mr-2 h-4 w-4" />
                    Set loss reason ({page.selectedIds.size})
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-8">
              {FORECAST_PROBABILITIES.map((probability) => {
                const summary = (page.campaignTotals ?? page.workspace!).probabilities.find(
                  (item) => item.probability === probability,
                ) ?? { count: 0, value: 0 };
                const selected = page.filters.stage === probability;
                return (
                  <button
                    key={probability}
                    onClick={() => page.setStage(selected ? "all" : probability)}
                    className={`rounded-xl border p-4 text-left transition hover:-translate-y-0.5 hover:shadow-sm ${selected ? `${FORECAST_STAGE[probability].soft} ring-2 ring-current/10` : "bg-card"}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-2xl font-bold">{probability}%</span>
                      <span
                        className={`h-3 w-3 rounded-full ${FORECAST_STAGE[probability].color}`}
                      />
                    </div>
                    <div className="mt-2 text-sm font-semibold">
                      {FORECAST_STAGE[probability].label}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {FORECAST_STAGE[probability].description}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {summary.count} opportunities · {formatZar(summary.value)}
                    </div>
                  </button>
                );
              })}
              {(() => {
                const lost = (page.campaignTotals ?? page.workspace!).lost ?? { count: 0, value: 0 };
                const selected = page.filters.stage === "lost";
                return (
                  <button
                    onClick={() => page.setStage(selected ? "all" : "lost")}
                    className={`rounded-xl border p-4 text-left transition hover:-translate-y-0.5 hover:shadow-sm ${selected ? `${FORECAST_LOST_STAGE.soft} ring-2 ring-current/10` : "bg-card"}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-2xl font-bold">Lost</span>
                      <span className={`h-3 w-3 rounded-full ${FORECAST_LOST_STAGE.color}`} />
                    </div>
                    <div className="mt-2 text-sm font-semibold">{FORECAST_LOST_STAGE.label}</div>
                    <div className="text-xs text-muted-foreground">{FORECAST_LOST_STAGE.description}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {lost.count} opportunities · {formatZar(lost.value)}
                    </div>
                  </button>
                );
              })()}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Kpi icon={Users} label="Active opportunities" value={String(summary.totalCount)} />
              <Kpi
                icon={CircleDollarSign}
                label="Raw pipeline"
                value={formatZar(summary.rawValue)}
                onClick={() => page.setRawPipelineReportOpen(true)}
              />
              <Kpi
                icon={CheckCircle2}
                label="Weighted pipeline (50% quote approved + 80% proforma)"
                value={formatZar(summary.weightedValue)}
                onClick={() => page.openWeightedPipelineReport("all")}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {([50, 80] as const).map((probability) => {
                const bucket = (page.campaignTotals ?? page.workspace!).probabilities.find(
                  (item) => item.probability === probability,
                ) ?? { count: 0, value: 0 };
                return (
                  <Kpi
                    key={probability}
                    icon={probability === 50 ? FileCheck2 : FileText}
                    label={`${FORECAST_STAGE[probability].label} (${probability}%) · ${bucket.count} opportunities`}
                    value={formatZar(bucket.value)}
                    onClick={() => page.openWeightedPipelineReport(probability)}
                  />
                );
              })}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <AudienceKpi
                icon={MailCheck}
                label="Email eligible"
                value={page.workspace!.emailAudience.eligibleCount}
                description="Unique active-opportunity recipients available for campaigns"
                onClick={() => setEmailAudienceDialog("eligible")}
              />
              <AudienceKpi
                icon={MailX}
                label="Unsubscribed"
                value={page.workspace!.emailAudience.unsubscribedCount}
                description="Unique active-opportunity recipients who opted out"
                warning={page.workspace!.emailAudience.unsubscribedCount > 0}
                onClick={() => setEmailAudienceDialog("unsubscribed")}
              />
            </div>

            <DeliverabilityPanel deliverability={page.workspace!.deliverability} />

            <Card className="p-3">
              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-6">
                <div className="relative xl:col-span-2">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={page.filters.search}
                    onChange={(event) => page.setSearch(event.target.value)}
                    placeholder="Search organization, contact, product…"
                    className="pl-9"
                  />
                </div>
                <FilterSelect
                  value={page.filters.productId}
                  onChange={page.setProductId}
                  placeholder="Product"
                  allLabel="All products"
                  options={page.workspace!.products.map((item) => ({
                    value: item.id,
                    label: item.name,
                  }))}
                />
                <FilterSelect
                  value={page.filters.owner}
                  onChange={page.setOwner}
                  placeholder="Owner"
                  allLabel="All owners"
                  options={page.owners.map((item) => ({ value: item, label: item }))}
                />
                <FilterSelect
                  value={page.filters.contactAge}
                  onChange={page.setContactAge}
                  placeholder="Last contact"
                  allLabel="Any contact age"
                  options={[
                    { value: "7", label: "7+ days" },
                    { value: "14", label: "14+ days" },
                    { value: "30", label: "30+ days" },
                  ]}
                />
                <FilterSelect
                  value={page.filters.emailFilter}
                  onChange={page.setEmailFilter}
                  placeholder="Email"
                  allLabel="Any email status"
                  options={[
                    { value: "present", label: "Has email" },
                    { value: "missing", label: "Missing email" },
                    { value: "suppressed", label: "Suppressed" },
                  ]}
                />
              </div>
            </Card>

            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b px-4 py-3">
                <div>
                  <h2 className="font-semibold">Opportunities</h2>
                  <p className="text-xs text-muted-foreground">
                    {page.opportunityTotalCount} records match the current view
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <SortMenu options={page.sortOptions} value={page.sort} onChange={page.setSort} />
                  {page.workspace!.viewer.canDelete ? (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!page.selectedIds.size || Boolean(page.removalProgress)}
                        onClick={() => setRemovalDialog("selected")}
                      >
                        <Trash2 className="h-4 w-4" /> Remove selected ({page.selectedIds.size})
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={Boolean(page.removalProgress)}
                        onClick={() => setRemovalDialog("allImported")}
                      >
                        {page.removalProgress?.mode === "allImported" ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" /> Removed{" "}
                            {page.removalProgress.deleted}
                          </>
                        ) : (
                          <>
                            <Trash2 className="h-4 w-4" /> Remove all imported Leads
                          </>
                        )}
                      </Button>
                    </>
                  ) : null}
                  {page.filters.stage === "lost" ? (
                    <Badge className={FORECAST_LOST_STAGE.soft}>{FORECAST_LOST_STAGE.label}</Badge>
                  ) : page.filters.stage !== "all" ? (
                    <Badge className={FORECAST_STAGE[page.filters.stage].soft}>
                      {page.filters.stage}% · {FORECAST_STAGE[page.filters.stage].label}
                    </Badge>
                  ) : null}
                </div>
              </div>
              <div className="overflow-x-auto">
                <Table className="min-w-[1050px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12">
                        <Checkbox
                          checked={visibleAllSelected}
                          onCheckedChange={(checked) =>
                            page.setPageSelected(
                              page.opportunities.map((item) => item.id),
                              checked === true,
                            )
                          }
                          aria-label="Select opportunities on this page"
                        />
                      </TableHead>
                      <TableHead>Organization / opportunity</TableHead>
                      <TableHead>Contact</TableHead>
                      <TableHead>Lead source</TableHead>
                      <TableHead>Product</TableHead>
                      <TableHead>Probability</TableHead>
                      <TableHead>Value</TableHead>
                      <TableHead>Last contact</TableHead>
                      <TableHead className="w-10" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {page.opportunities.map((item) => (
                      <TableRow
                        key={item.id}
                        className="cursor-pointer"
                        onClick={() => page.setSelectedDealId(item.id)}
                      >
                        <TableCell onClick={(event) => event.stopPropagation()}>
                          <Checkbox
                            checked={page.selectedIds.has(item.id)}
                            onCheckedChange={() => page.toggleSelected(item.id)}
                            aria-label={`Select ${item.account}`}
                          />
                        </TableCell>
                        <TableCell>
                          <div className="font-medium">{item.account}</div>
                          <div className="max-w-64 truncate text-xs text-muted-foreground">
                            {item.name}
                          </div>
                          {quotesFor(item.id).length ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="mt-1 h-6 gap-1 px-2 text-xs"
                              onClick={(event) => {
                                event.stopPropagation();
                                viewOpportunityQuotes(item.id, item.account);
                              }}
                            >
                              <FileText className="h-3 w-3" />
                              {viewLinkedDocumentsLabel(quotesFor(item.id))}
                            </Button>
                          ) : null}
                          {item.quoteApproval === "pending" ? (
                            <Badge variant="outline" className="ml-1 mt-1 border-amber-300 bg-amber-50 text-[10px] text-amber-800">
                              Awaiting approval
                            </Badge>
                          ) : item.quoteApproval === "not_sent" && item.probability === 40 ? (
                            <Badge variant="outline" className="ml-1 mt-1 text-[10px]">
                              Not sent for approval
                            </Badge>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <div>{item.contactName || "No contact"}</div>
                          <div className="text-xs text-muted-foreground">
                            {item.contactEmail || "Missing email"}
                          </div>
                          {item.emailSuppression ? (
                            <Badge variant="destructive" className="mt-1">
                              Suppressed
                            </Badge>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <div className="max-w-40 text-sm">{item.leadSource || "Unknown"}</div>
                        </TableCell>
                        <TableCell>
                          {item.quoteProducts.length ? <div className="flex max-w-80 flex-wrap gap-1">{item.quoteProducts.map(product => <Badge key={product.productId} variant="secondary" className="whitespace-normal">{product.name}</Badge>)}</div> : <Badge variant="secondary">{item.productName}</Badge>}
                        </TableCell>
                        <TableCell>
                          {item.status === "Closed Lost" ? (
                            <>
                              <Badge variant="outline" className={FORECAST_LOST_STAGE.soft}>
                                {FORECAST_LOST_STAGE.label}
                              </Badge>
                              <div className="mt-1 max-w-56 text-xs text-muted-foreground">
                                {item.lossReason || "No loss reason"}
                              </div>
                            </>
                          ) : (
                            <Badge
                              variant="outline"
                              className={FORECAST_STAGE[item.probability].soft}
                            >
                              {item.probability}% · {FORECAST_STAGE[item.probability].label}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="font-medium">{formatZar(item.value)}</div>
                          {item.probability === 50 || item.probability === 80 ? (
                            <div className="text-xs text-muted-foreground">
                              {formatZar(item.weightedValue)} approved value
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell
                          className={daysSince(item.lastActivityAt) >= 14 ? "text-amber-700" : ""}
                        >
                          <span className="whitespace-nowrap" title="Latest saved update, contact, or successful send">
                            {formatLastActivity(item.lastActivityAt, page.workspace?.timeZone)}
                          </span>
                        </TableCell>
                        <TableCell>
                          <ChevronRight className="h-4 w-4 text-muted-foreground" />
                        </TableCell>
                      </TableRow>
                    ))}
                    {page.isOpportunityPageLoading ? (
                      <TableRow>
                        <TableCell
                          colSpan={9}
                          className="py-14 text-center text-sm text-muted-foreground"
                        >
                          Loading opportunities…
                        </TableCell>
                      </TableRow>
                    ) : null}
                    {!page.isOpportunityPageLoading && !page.opportunities.length ? (
                      <TableRow>
                        <TableCell colSpan={9} className="py-14 text-center">
                          <div className="font-medium">No opportunities found</div>
                          <div className="mt-1 text-sm text-muted-foreground">
                            Change the filters or import a Lead or Contact.
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </TableBody>
                </Table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
                <div className="text-sm text-muted-foreground">
                  Page {page.pageNumber} · Up to 30 opportunities per page
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!page.canGoPrevious || page.isOpportunityPageLoading}
                    onClick={page.goToPreviousPage}
                  >
                    <ChevronLeft className="h-4 w-4" /> Previous
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!page.canGoNext || page.isOpportunityPageLoading}
                    onClick={page.goToNextPage}
                  >
                    Next <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </Card>
          </>
        )}
      </div>

      {moduleView === "campaigns" && page.workspace ? (
        <>
          <OpportunityDrawer
            page={page}
            linkedQuotes={page.selectedDealId ? quotesFor(page.selectedDealId) : []}
            onViewQuote={setPreviewQuoteId}
          />
          <DealQuotePickerDialog
            dealName={quotePicker?.name ?? "Opportunity"}
            quotes={quotePicker?.quotes ?? []}
            open={quotePicker !== null}
            onOpenChange={(open) => !open && setQuotePicker(null)}
            onSelect={(quote) => {
              setQuotePicker(null);
              setPreviewQuoteId(quote.id);
            }}
          />
          <QuotePreviewDialog
            quoteId={previewQuoteId}
            open={previewQuoteId !== null}
            onOpenChange={(open) => !open && setPreviewQuoteId(null)}
          />
          <PipelineReportSheet
            open={page.rawPipelineReportOpen}
            onOpenChange={page.setRawPipelineReportOpen}
            title="Raw pipeline report"
            description={`Every positive-value, non-lost opportunity contributing to the Raw Pipeline total${page.filters.owner !== "all" ? ` for ${page.filters.owner}` : ""}.`}
            emptyText="No monetary opportunities contribute to Raw Pipeline."
            quotesFor={quotesFor}
            onViewQuote={setPreviewQuoteId}
            report={page.rawPipelineReport}
            pageNumber={page.rawPipelineReportPageNumber}
            canGoToPrevious={page.canGoToPreviousRawPipelinePage}
            canGoToNext={page.canGoToNextRawPipelinePage}
            onPrevious={page.goToPreviousRawPipelinePage}
            onNext={page.goToNextRawPipelinePage}
          />
          <PipelineReportSheet
            open={page.weightedPipelineReportStage !== null}
            onOpenChange={(open) => !open && page.openWeightedPipelineReport(null)}
            {...weightedReportText(page.weightedPipelineReportStage, page.filters.owner)}
            quotesFor={quotesFor}
            onViewQuote={setPreviewQuoteId}
            report={page.weightedPipelineReport}
            pageNumber={page.weightedPipelineReportPageNumber}
            canGoToPrevious={page.canGoToPreviousWeightedPipelinePage}
            canGoToNext={page.canGoToNextWeightedPipelinePage}
            onPrevious={page.goToPreviousWeightedPipelinePage}
            onNext={page.goToNextWeightedPipelinePage}
          />
          <ImportSheet page={page} initialSourceId={initialSourceId} />
          <CampaignDialog page={page} />
          <EmailAudienceDialog
            audience={page.workspace.emailAudience}
            status={emailAudienceDialog}
            onOpenChange={(open) => {
              if (!open) setEmailAudienceDialog(null);
            }}
          />
          <AlertDialog
            open={removalDialog !== null}
            onOpenChange={(open) => {
              if (!open && !page.removalProgress) setRemovalDialog(null);
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {removalDialog === "allImported"
                    ? "Remove all imported Lead opportunities?"
                    : `Remove ${page.selectedIds.size} selected opportunit${page.selectedIds.size === 1 ? "y" : "ies"}?`}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {removalDialog === "allImported"
                    ? "Every active Forecast opportunity imported from a Lead will be permanently removed. The original Leads, Contacts, Quotes, and historical email records will be preserved."
                    : "The selected Forecast opportunities will be permanently removed. Source Leads and Contacts, Quotes, and historical email records will be preserved."}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={Boolean(page.removalProgress)}>
                  Cancel
                </AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  disabled={Boolean(page.removalProgress)}
                  onClick={(event) => {
                    event.preventDefault();
                    void (async () => {
                      const removed =
                        removalDialog === "allImported"
                          ? await page.handleRemoveAllImportedLeads()
                          : await page.handleRemoveSelected(Array.from(page.selectedIds));
                      if (removed) setRemovalDialog(null);
                    })();
                  }}
                >
                  {page.removalProgress ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Removing…
                    </>
                  ) : (
                    "Remove opportunities"
                  )}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <AlertDialog
            open={approvalDialogOpen}
            onOpenChange={(open) => {
              if (!page.approvalBusy) setApprovalDialogOpen(open);
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Send quotes for approval?</AlertDialogTitle>
                <AlertDialogDescription>
                  Your unapproved quotes on the {page.selectedIds.size} selected opportunit
                  {page.selectedIds.size === 1 ? "y" : "ies"} will be sent to the sales manager for
                  approval. Opportunities stay at 40% until a quote is approved, then move to 50%.
                  Quotes that are already awaiting approval or approved are skipped.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={page.approvalBusy}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  disabled={page.approvalBusy}
                  onClick={(event) => {
                    event.preventDefault();
                    void (async () => {
                      const sent = await page.handleSubmitForApproval(Array.from(page.selectedIds));
                      if (sent) setApprovalDialogOpen(false);
                    })();
                  }}
                >
                  {page.approvalBusy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Sending…
                    </>
                  ) : (
                    "Send for approval"
                  )}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Dialog
            open={lossReasonDialogOpen}
            onOpenChange={(open) => {
              if (!page.lossReasonBusy) setLossReasonDialogOpen(open);
            }}
          >
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Set loss reason</DialogTitle>
                <DialogDescription>
                  Applies to the {page.selectedIds.size} selected closed-lost deal
                  {page.selectedIds.size === 1 ? "" : "s"}. Selected deals that are not closed lost
                  are skipped. Choose &quot;No reason&quot; to clear it.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="bulk-loss-reason">Reason for loss</Label>
                <LossReasonSelect
                  id="bulk-loss-reason"
                  value={bulkLossReason}
                  onChange={setBulkLossReason}
                  disabled={page.lossReasonBusy}
                />
              </div>
              <DialogFooter>
                <Button
                  variant="outline"
                  onClick={() => setLossReasonDialogOpen(false)}
                  disabled={page.lossReasonBusy}
                >
                  Cancel
                </Button>
                <Button
                  disabled={page.lossReasonBusy}
                  onClick={() => {
                    void (async () => {
                      const updated = await page.handleUpdateLossReasons(
                        Array.from(page.selectedIds),
                        bulkLossReason,
                      );
                      if (updated) {
                        setLossReasonDialogOpen(false);
                        page.setSelectedIds(new Set());
                      }
                    })();
                  }}
                >
                  {page.lossReasonBusy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Updating…
                    </>
                  ) : (
                    "Apply"
                  )}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <TemplateManager
            page={page}
            open={templateManagerOpen}
            onOpenChange={setTemplateManagerOpen}
          />
        </>
      ) : null}
    </AppShell>
  );
}

function AudienceKpi({
  icon: Icon,
  label,
  value,
  description,
  warning,
  onClick,
}: {
  icon: typeof Users;
  label: string;
  value: number;
  description: string;
  warning?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-3 rounded-xl border bg-card p-4 text-left transition hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${warning ? "border-amber-200 bg-amber-50/40" : ""}`}
      aria-label={`View ${label.toLowerCase()} recipients`}
    >
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${warning ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"}`}
      >
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <div className="text-sm font-medium">{label}</div>
          <div className="text-xl font-semibold">{value}</div>
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">{description}</div>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

function EmailAudienceDialog({
  audience,
  status,
  onOpenChange,
}: {
  audience: NonNullable<ReturnType<typeof useForecastPage>["workspace"]>["emailAudience"];
  status: "eligible" | "unsubscribed" | null;
  onOpenChange: (open: boolean) => void;
}) {
  const rows = status ? audience[status] : [];
  const title = status === "unsubscribed" ? "Unsubscribed recipients" : "Email-eligible recipients";
  const description =
    status === "unsubscribed"
      ? "These unique recipients opted out and are excluded from future Forecast campaigns."
      : "These unique recipients have a valid email and no active suppression.";
  return (
    <Dialog open={status !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-4xl overflow-hidden">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {description} {rows.length} recipient{rows.length === 1 ? "" : "s"}.
          </DialogDescription>
        </DialogHeader>
        <ScrollArea className="max-h-[60vh] rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Contact</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Accounts</TableHead>
                <TableHead>Status date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.email}>
                  <TableCell className="font-medium">{row.contactName}</TableCell>
                  <TableCell>{row.email}</TableCell>
                  <TableCell>{row.accounts.join(", ") || "Not linked"}</TableCell>
                  <TableCell>
                    {row.statusDate ? formatDate(row.statusDate) : "Eligible now"}
                  </TableCell>
                </TableRow>
              ))}
              {!rows.length ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-10 text-center text-muted-foreground">
                    No recipients in this group.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  warning,
  onClick,
}: {
  icon: typeof Users;
  label: string;
  value: string;
  warning?: boolean;
  onClick?: () => void;
}) {
  const content = (
    <>
      <div
        className={`flex h-9 w-9 items-center justify-center rounded-lg ${warning ? "bg-amber-100 text-amber-700" : "bg-muted text-muted-foreground"}`}
      >
        <Icon className="h-4 w-4" />
      </div>
      <div>
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="text-lg font-semibold">{value}</div>
      </div>
      {onClick ? <ChevronRight className="ml-auto h-4 w-4 text-muted-foreground" /> : null}
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="flex items-center gap-3 rounded-xl border bg-card p-4 text-left transition hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`View ${label.toLowerCase()} report`}
      >
        {content}
      </button>
    );
  }
  return <Card className="flex items-center gap-3 p-4">{content}</Card>;
}

type ForecastPage = ReturnType<typeof useForecastPage>;

function weightedReportText(stage: null | "all" | 50 | 80, owner: string) {
  const forOwner = owner !== "all" ? ` for ${owner}` : "";
  if (stage === 50 || stage === 80) {
    const label = FORECAST_STAGE[stage].label;
    return {
      title: `${label} (${stage}%) report`,
      description: `Every ${stage}% ${label} opportunity${forOwner}, at its approved quote total, with its quotes.`,
      emptyText: `No ${stage}% ${label} opportunities.`,
    };
  }
  return {
    title: "Weighted pipeline report",
    description: `Every 50% Quote approved and 80% Proforma invoice opportunity, at its approved quote total, contributing to the Weighted Pipeline${forOwner}.`,
    emptyText: "No 50% or 80% opportunities contribute to Weighted Pipeline.",
  };
}

function PipelineReportSheet({
  open,
  onOpenChange,
  title,
  description,
  emptyText,
  quotesFor,
  onViewQuote,
  report,
  pageNumber,
  canGoToPrevious,
  canGoToNext,
  onPrevious,
  onNext,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  emptyText: string;
  quotesFor: (dealId: string) => DealQuoteLink[];
  onViewQuote: (quoteId: string) => void;
  report: ForecastPage["rawPipelineReport"] | ForecastPage["weightedPipelineReport"];
  pageNumber: number;
  canGoToPrevious: boolean;
  canGoToNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-5xl">
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <div className="space-y-4 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Card className="p-4">
              <div className="text-xs text-muted-foreground">Contributing deals</div>
              <div className="text-2xl font-semibold">{report?.totalCount ?? "—"}</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-muted-foreground">Reconciled total</div>
              <div className="text-2xl font-semibold">
                {report ? formatZar(report.totalValue) : "—"}
              </div>
            </Card>
          </div>

          <div className="overflow-x-auto rounded-md border">
            <Table className="min-w-[960px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Opportunity</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead>Quotes</TableHead>
                  <TableHead className="text-right">Value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report?.records.map((record) => (
                  <TableRow key={record.id}>
                    <TableCell className="font-medium">{record.name}</TableCell>
                    <TableCell>{record.account}</TableCell>
                    <TableCell>{record.ownerName}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{record.source}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={FORECAST_STAGE[record.probability].soft}>
                        {record.probability}% · {FORECAST_STAGE[record.probability].label}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {quotesFor(record.id).length ? (
                        <div className="flex flex-wrap gap-1">
                          {quotesFor(record.id).map((link) => (
                            <Button
                              key={link.id}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 gap-1 px-2 text-xs"
                              onClick={() => onViewQuote(link.id)}
                              title={`${link.status} · ${formatZar(link.total)}`}
                            >
                              <FileText className="h-3 w-3" />
                              {linkedDocumentNumber(link)} · {formatZar(link.total)}
                            </Button>
                          ))}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      {formatZar(record.value)}
                    </TableCell>
                  </TableRow>
                ))}
                {!report ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-12 text-center text-muted-foreground">
                      Loading pipeline report…
                    </TableCell>
                  </TableRow>
                ) : null}
                {report && !report.records.length ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-12 text-center text-muted-foreground">
                      {emptyText}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>

          <div className="flex items-center justify-between">
            <Button
              variant="outline"
              disabled={!canGoToPrevious || !report}
              onClick={onPrevious}
            >
              <ChevronLeft className="mr-2 h-4 w-4" /> Previous
            </Button>
            <span className="text-sm text-muted-foreground">
              Page {pageNumber} · Up to 30 records per page
            </span>
            <Button
              variant="outline"
              disabled={!canGoToNext || !report}
              onClick={onNext}
            >
              Next <ChevronRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function DeliverabilityPanel({
  deliverability,
}: {
  deliverability: NonNullable<ReturnType<typeof useForecastPage>["workspace"]>["deliverability"];
}) {
  const statusLabel = {
    healthy: "Healthy",
    building: "Building reputation",
    attention: "Needs attention",
    critical: "Action required",
  }[deliverability.status];
  const warning = deliverability.status === "attention" || deliverability.status === "critical";
  return (
    <Card className={`p-4 ${warning ? "border-amber-200 bg-amber-50/40" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-lg ${warning ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"}`}
          >
            {warning ? <AlertTriangle className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="font-semibold">Email deliverability</div>
              <Badge variant={deliverability.status === "critical" ? "destructive" : "secondary"}>
                {statusLabel}
              </Badge>
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              Reply-To: {deliverability.replyToEmail} · One-click unsubscribe and automatic
              suppression are enabled.
            </div>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-x-5 gap-y-2 text-center text-xs sm:grid-cols-6">
          {[
            ["Accepted", deliverability.acceptedCount],
            ["Delivered", deliverability.deliveredCount],
            ["Bounced", deliverability.bouncedCount],
            ["Complaints", deliverability.complainedCount],
            ["Failed", deliverability.failedCount],
            ["Suppressed", deliverability.suppressedCount],
          ].map(([label, value]) => (
            <div key={label}>
              <div className="font-semibold text-foreground">{value}</div>
              <div className="text-muted-foreground">{label}</div>
            </div>
          ))}
        </div>
      </div>
      {deliverability.warnings.length ? (
        <div className="mt-3 space-y-1 border-t border-amber-200 pt-3 text-xs text-amber-900">
          {deliverability.warnings.map((item) => (
            <div key={item}>• {item}</div>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

function FilterSelect({
  value,
  onChange,
  placeholder,
  allLabel,
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  allLabel: string;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{allLabel}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function OpportunityDrawer({
  page,
  linkedQuotes,
  onViewQuote,
}: {
  page: ReturnType<typeof useForecastPage>;
  linkedQuotes: DealQuoteLink[];
  onViewQuote: (quoteId: string) => void;
}) {
  const details = page.details;
  const [probability, setProbability] = useState<ForecastProbability>(20);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [lossReason, setLossReason] = useState("");
  useEffect(() => {
    if (!details) return;
    setProbability(details.opportunity.probability);
    setLossReason(details.opportunity.lossReason);
  }, [details]);
  const opportunity = details?.opportunity;
  const isLost = opportunity?.status === "Closed Lost";
  const canEditOpportunity = Boolean(page.workspace?.viewer.canEdit) && !isLost;
  return (
    <Sheet
      open={!!page.selectedDealId}
      onOpenChange={(open) => !open && page.setSelectedDealId(null)}
    >
      <SheetContent className="w-full overflow-y-auto p-0 sm:max-w-2xl">
        {!opportunity ? (
          <div className="p-8 text-sm text-muted-foreground">Loading opportunity…</div>
        ) : (
          <>
            <SheetHeader className="border-b p-6">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Forecast opportunity
              </div>
              <SheetTitle className="text-xl">{opportunity.account}</SheetTitle>
              <SheetDescription>
                {opportunity.contactName || "No contact"} · {opportunity.productName}
              </SheetDescription>
              <div className="flex flex-wrap gap-2 pt-2">
                {isLost ? (
                  <Badge className={FORECAST_LOST_STAGE.soft}>{FORECAST_LOST_STAGE.label}</Badge>
                ) : (
                  <Badge className={FORECAST_STAGE[opportunity.probability].soft}>
                    {opportunity.probability}% · {FORECAST_STAGE[opportunity.probability].label}
                  </Badge>
                )}
                <Badge variant="outline">{formatZar(opportunity.value)}</Badge>
              </div>
            </SheetHeader>
            <Tabs defaultValue="overview" className="p-6">
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="notes">Notes ({details.notes.length})</TabsTrigger>
                <TabsTrigger value="email">
                  Email history ({details.emailActivities.length})
                </TabsTrigger>
              </TabsList>
              <TabsContent value="overview" className="mt-5 space-y-5">
                {linkedQuotes.length ? (
                  <div className="space-y-2 rounded-lg border p-3">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <FileText className="h-4 w-4 text-primary" /> Documents for this opportunity
                    </div>
                    {linkedQuotes.map((quote) => (
                      <div
                        key={quote.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/40 px-3 py-2 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="font-medium">
                            {linkedDocumentNumber(quote)}
                            <span className="ml-1.5 text-xs font-normal capitalize text-muted-foreground">
                              {linkedDocumentLabel(quote)}
                            </span>
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {quote.invoiceNumber ? `From ${quote.quoteNumber}` : quote.status} · {quote.date} ·{" "}
                            {formatZar(quote.total)}
                          </div>
                        </div>
                        <Button size="sm" variant="outline" className="gap-1" onClick={() => onViewQuote(quote.id)}>
                          <FileText className="h-3.5 w-3.5" /> View {linkedDocumentLabel(quote)}
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : null}
                {isLost ? (
                  <div className="space-y-3 rounded-lg border border-rose-200 bg-rose-50/60 p-4">
                    <div className="space-y-2">
                      <Label htmlFor="drawer-loss-reason">Reason for loss</Label>
                      <LossReasonSelect
                        id="drawer-loss-reason"
                        value={lossReason}
                        original={opportunity.lossReason}
                        onChange={setLossReason}
                        disabled={!page.workspace?.viewer.canEdit || page.lossReasonBusy}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        This deal is closed lost. Reopen it in Deals to change its stage.
                      </span>
                      <Button
                        size="sm"
                        disabled={
                          !page.workspace?.viewer.canEdit ||
                          page.lossReasonBusy ||
                          lossReason === opportunity.lossReason
                        }
                        onClick={() =>
                          void page.handleUpdateLossReasons([opportunity.id], lossReason)
                        }
                      >
                        {page.lossReasonBusy ? "Saving…" : "Save loss reason"}
                      </Button>
                    </div>
                  </div>
                ) : null}
                {!isLost &&
                details.recommendation.suggestedProbability !== null &&
                details.recommendation.suggestedProbability !== opportunity.probability ? (
                  <div className="flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-blue-900">
                    <FileText className="mt-0.5 h-4 w-4" />
                    <div className="text-sm">
                      <div className="font-semibold">
                        Suggested: {details.recommendation.suggestedProbability}%
                      </div>
                      <div>
                        Based on linked{" "}
                        {details.recommendation.invoice?.status === "Paid"
                          ? "paid invoice"
                          : `quote status ${details.recommendation.quote?.status}`}
                        . You decide whether to apply it.
                      </div>
                    </div>
                  </div>
                ) : null}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Forecast probability</Label>
                    <Select
                      value={String(probability)}
                      onValueChange={(value) =>
                        setProbability(Number(value) as ForecastProbability)
                      }
                      disabled={!canEditOpportunity}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {FORECAST_PROBABILITIES.map((item) => (
                          <SelectItem
                            key={item}
                            value={String(item)}
                            // 80% / 100% follow the invoice (proforma / paid); the suggestion based
                            // on the linked invoice stays selectable.
                            disabled={
                              !isManualProbabilityChoice(item, opportunity.probability) &&
                              details.recommendation.suggestedProbability !== item
                            }
                          >
                            {item}% · {FORECAST_STAGE[item].label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid gap-3 rounded-lg border p-4 text-sm sm:grid-cols-2">
                  <div>
                    <div className="text-xs text-muted-foreground">Contact email</div>
                    <div>{opportunity.contactEmail || "Missing"}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Owner</div>
                    <div>{opportunity.ownerName}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Last Contact</div>
                    <div>{formatLastActivity(opportunity.lastActivityAt, page.workspace?.timeZone)}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Approved pipeline value</div>
                    <div>
                      {opportunity.probability === 50 || opportunity.probability === 80
                        ? formatZar(opportunity.weightedValue)
                        : "Not included until 50%"}
                    </div>
                  </div>
                </div>
                <Button
                  disabled={!canEditOpportunity || saving}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      await page.updateOpportunity({
                        dealId: opportunity.id as never,
                        probability,
                      });
                      toast.success("Forecast updated");
                    } catch (error) {
                      toast.error("Update failed", { description: friendlyError(error) });
                    } finally {
                      setSaving(false);
                    }
                  }}
                >
                  {saving ? "Saving…" : "Save changes"}
                </Button>
              </TabsContent>
              <TabsContent value="notes" className="mt-5 space-y-4">
                <div className="space-y-2">
                  <Label>Add an append-only note</Label>
                  <Textarea
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="What happened and what comes next?"
                    disabled={!page.workspace?.viewer.canEdit}
                  />
                  <Button
                    size="sm"
                    disabled={!note.trim() || !page.workspace?.viewer.canEdit}
                    onClick={async () => {
                      try {
                        await page.addNote({ dealId: opportunity.id as never, body: note });
                        setNote("");
                        toast.success("Note added");
                      } catch (error) {
                        toast.error("Note not added", { description: friendlyError(error) });
                      }
                    }}
                  >
                    <Plus className="mr-2 h-4 w-4" />
                    Add note
                  </Button>
                </div>
                <div className="space-y-3">
                  {details.notes.map((item) => (
                    <div key={item.id} className="rounded-lg border p-3">
                      <p className="whitespace-pre-wrap text-sm">{item.body}</p>
                      <div className="mt-2 text-xs text-muted-foreground">
                        {item.authorName} · {formatDate(item.createdAt)}
                      </div>
                    </div>
                  ))}
                  {!details.notes.length ? (
                    <div className="py-8 text-center text-sm text-muted-foreground">
                      No notes yet.
                    </div>
                  ) : null}
                </div>
              </TabsContent>
              <TabsContent value="email" className="mt-5 space-y-3">
                {details.emailSuppression ? (
                  <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-red-900">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="text-sm">
                      <div className="font-semibold">Email sending is suppressed</div>
                      <div>{details.emailSuppression.label}</div>
                      <div className="mt-1 text-xs">
                        Protected since {formatDate(details.emailSuppression.updatedAt)}.
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="text-sm">This recipient is currently eligible for email.</div>
                  </div>
                )}
                {details.emailActivities.map((item) => (
                  <div key={item.id} className="rounded-lg border p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-medium">{item.subject}</div>
                        <div className="text-xs text-muted-foreground">
                          To {item.recipientEmail} · by {item.sentByName}
                        </div>
                      </div>
                      <Badge
                        variant={
                          item.status === "bounced" ||
                          item.status === "complained" ||
                          item.status === "failed"
                            ? "destructive"
                            : "secondary"
                        }
                      >
                        {item.status.replaceAll("_", " ")}
                      </Badge>
                    </div>
                    <div className="mt-2 text-xs text-muted-foreground">
                      {formatDate(item.createdAt)}
                      {item.senderEmail ? ` · From ${item.senderEmail}` : ""}
                      {item.replyToEmail ? ` · Reply-To ${item.replyToEmail}` : ""}
                      {item.errorMessage ? ` · ${item.errorMessage}` : ""}
                    </div>
                  </div>
                ))}
                {!details.emailActivities.length ? (
                  <div className="py-8 text-center text-sm text-muted-foreground">
                    No Forecast emails have been sent for this opportunity.
                  </div>
                ) : null}
              </TabsContent>
            </Tabs>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function ImportSheet({
  page,
  initialSourceId,
}: {
  page: ReturnType<typeof useForecastPage>;
  initialSourceId: string | null;
}) {
  const [productId, setProductId] = useState("");
  const [search, setSearch] = useState("");
  const rows =
    page.importTab === "lead" ? (page.candidates?.leads ?? []) : (page.candidates?.contacts ?? []);
  const eligibleLeadIds = (page.candidates?.leads ?? [])
    .filter((lead) => productId && !lead.importedProductIds.includes(productId))
    .map((lead) => lead.id);
  const filtered = rows.filter(
    (item) =>
      (!initialSourceId || item.id === initialSourceId) &&
      (!search.trim() ||
        [item.name, item.company, item.email].some((value) =>
          value.toLowerCase().includes(search.toLowerCase()),
        )),
  );
  return (
    <Sheet open={page.isImportOpen} onOpenChange={page.setIsImportOpen}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>Add to Forecast</SheetTitle>
          <SheetDescription>
            Choose a source record and one product. The source record remains unchanged.
          </SheetDescription>
        </SheetHeader>
        <div className="mt-6 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select value={productId} onValueChange={setProductId}>
              <SelectTrigger>
                <SelectValue placeholder="Select required product" />
              </SelectTrigger>
              <SelectContent>
                {page.workspace?.products.map((product) => (
                  <SelectItem key={product.id} value={product.id}>
                    {product.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search candidates…"
            />
          </div>
          <Tabs
            value={page.importTab}
            onValueChange={(value) => page.setImportTab(value as "lead" | "contact")}
          >
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="lead">Leads</TabsTrigger>
              <TabsTrigger value="contact">Contacts</TabsTrigger>
            </TabsList>
            <TabsContent value={page.importTab} className="space-y-2 pt-3">
              {page.importTab === "lead" ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 p-3">
                  <div className="min-w-0">
                    <div className="font-medium">Add every eligible lead</div>
                    <div className="text-sm text-muted-foreground">
                      {productId
                        ? `${eligibleLeadIds.length} lead${eligibleLeadIds.length === 1 ? "" : "s"} ready for this product`
                        : "Select a product to enable bulk import"}
                    </div>
                  </div>
                  <Button
                    type="button"
                    disabled={
                      !productId ||
                      !eligibleLeadIds.length ||
                      !page.workspace?.viewer.canEdit ||
                      Boolean(page.bulkImportProgress)
                    }
                    onClick={() => void page.handleBulkImportLeads(productId, eligibleLeadIds)}
                  >
                    {page.bulkImportProgress ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Adding {page.bulkImportProgress.processed}/{page.bulkImportProgress.total}
                      </>
                    ) : (
                      <>
                        <Plus className="h-4 w-4" /> Add all leads
                      </>
                    )}
                  </Button>
                </div>
              ) : null}
              {filtered.map((item) => {
                const imported = productId ? item.importedProductIds.includes(productId) : false;
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-lg border p-3"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{item.company}</div>
                      <div className="truncate text-sm text-muted-foreground">
                        {item.name} · {item.email || "missing email"}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant={imported ? "secondary" : "default"}
                      disabled={
                        !productId ||
                        imported ||
                        !page.workspace?.viewer.canEdit ||
                        Boolean(page.bulkImportProgress)
                      }
                      onClick={() => void page.handleImport(page.importTab, item.id, productId)}
                    >
                      {imported ? "Already added" : "Add"}
                    </Button>
                  </div>
                );
              })}
              {!filtered.length ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  No candidates found.
                </div>
              ) : null}
            </TabsContent>
          </Tabs>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function CampaignDialog({ page }: { page: ReturnType<typeof useForecastPage> }) {
  const preview = page.preview;
  return (
    <Dialog open={page.campaignOpen} onOpenChange={page.setCampaignOpen}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Send product touchpoint emails</DialogTitle>
          <DialogDescription>
            Each recipient gets a separate personalized email. Review templates and exclusions
            before sending.
          </DialogDescription>
        </DialogHeader>
        {!preview ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            Preparing current recipients and matching templates…
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <Card className="p-3">
                <div className="text-xs text-muted-foreground">Selected</div>
                <div className="text-xl font-semibold">{preview.requestedCount}</div>
              </Card>
              <Card className="p-3">
                <div className="text-xs text-muted-foreground">Ready</div>
                <div className="text-xl font-semibold text-emerald-700">
                  {preview.recipients.length}
                </div>
              </Card>
              <Card className="p-3">
                <div className="text-xs text-muted-foreground">Excluded</div>
                <div className="text-xl font-semibold text-amber-700">
                  {preview.excluded.length}
                </div>
              </Card>
            </div>
            <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">Deliverability protection enabled</div>
                <div>
                  From and Reply-To use {page.workspace?.deliverability.replyToEmail}. Bounced,
                  complained, unsubscribed, and duplicate recipients are excluded. Every email
                  includes a visible opt-out footer and one-click unsubscribe headers.
                </div>
              </div>
            </div>
            {preview.groups.map((group) => (
              <Card key={group.productId} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold">{group.productName}</div>
                    <div className="text-xs text-muted-foreground">
                      {group.recipientCount} recipient(s)
                    </div>
                  </div>
                  <Select
                    value={String(group.templateId)}
                    onValueChange={(templateId) =>
                      page.setTemplateSelections((current) => [
                        ...current.filter((item) => item.productId !== String(group.productId)),
                        { productId: String(group.productId), templateId },
                      ])
                    }
                  >
                    <SelectTrigger className="w-64">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {page.templates
                        .filter(
                          (template) => template.active && template.productId === group.productId,
                        )
                        .map((template) => (
                          <SelectItem key={template.id} value={template.id}>
                            {template.name}
                            {template.probability === null
                              ? " · any stage"
                              : ` · ${template.probability}%`}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="rounded-lg bg-muted/50 p-3">
                  <div className="text-xs font-semibold uppercase text-muted-foreground">
                    Personalized example
                  </div>
                  <div className="mt-2 font-medium">{group.example.subject}</div>
                  <EmailBodyPreview text={group.example.body} document={group.example.bodyDocument} className="mt-2" />
                </div>
              </Card>
            ))}
            {preview.excluded.length ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                <div className="flex items-center gap-2 font-semibold text-amber-900">
                  <AlertTriangle className="h-4 w-4" />
                  Excluded recipients
                </div>
                <div className="mt-2 space-y-1 text-sm text-amber-900">
                  {preview.excluded.map((item) => (
                    <div key={item.dealId}>
                      {item.account}: {item.reason}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => page.setCampaignOpen(false)}>
            Cancel
          </Button>
          <Button
            disabled={!preview?.recipients.length || page.isSendingCampaign}
            onClick={() => void page.handleQueueCampaign()}
          >
            <Send className="mr-2 h-4 w-4" />
            {page.isSendingCampaign
              ? "Sending..."
              : `Confirm and send ${preview?.recipients.length ?? 0}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TemplateManager({
  page,
  open,
  onOpenChange,
}: {
  page: ReturnType<typeof useForecastPage>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [productId, setProductId] = useState("");
  const [probability, setProbability] = useState("any");
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [bodyDocument, setBodyDocument] = useState<string | undefined>();
  const [active, setActive] = useState(false);
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<EmailBodyEditorHandle>(null);
  const insertVariable = (
    element: HTMLInputElement | HTMLTextAreaElement | null,
    value: string,
    token: string,
    setValue: (value: string) => void,
  ) => {
    const selectionStart = element?.selectionStart ?? value.length;
    const selectionEnd = element?.selectionEnd ?? selectionStart;
    const nextValue = `${value.slice(0, selectionStart)}${token}${value.slice(selectionEnd)}`;
    const nextCursorPosition = selectionStart + token.length;

    setValue(nextValue);
    window.requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(nextCursorPosition, nextCursorPosition);
    });
  };
  const reset = () => {
    setEditingId(null);
    setProductId("");
    setProbability("any");
    setName("");
    setSubject("");
    setBody("");
    setBodyDocument(undefined);
    setActive(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Forecast email templates</DialogTitle>
          <DialogDescription>
            Templates are product-specific. New templates stay inactive until an administrator
            reviews and activates them.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
          <ScrollArea className="h-[560px] rounded-lg border p-3">
            <div className="space-y-2">
              {page.templates.map((template) => (
                <button
                  key={template.id}
                  className="w-full rounded-lg border p-3 text-left hover:bg-muted/50"
                  onClick={() => {
                    setEditingId(template.id);
                    setProductId(template.productId);
                    setProbability(
                      template.probability === null ? "any" : String(template.probability),
                    );
                    setName(template.name);
                    setSubject(template.subject);
                    setBody(template.body);
                    setBodyDocument(template.bodyDocument);
                    setActive(template.active);
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-medium">{template.name}</div>
                    <Badge variant={template.active ? "default" : "secondary"}>
                      {template.active ? "Active" : "Inactive"}
                    </Badge>
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {template.productName} ·{" "}
                    {template.probability === null ? "Any stage" : `${template.probability}%`}
                  </div>
                </button>
              ))}
              {!page.templates.length ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  No templates yet.
                </div>
              ) : null}
            </div>
          </ScrollArea>
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Product</Label>
                <Select value={productId} onValueChange={setProductId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Required product" />
                  </SelectTrigger>
                  <SelectContent>
                    {page.workspace?.products.map((product) => (
                      <SelectItem key={product.id} value={product.id}>
                        {product.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Probability</Label>
                <Select value={probability} onValueChange={setProbability}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">Any stage</SelectItem>
                    {FORECAST_PROBABILITIES.map((item) => (
                      <SelectItem key={item} value={String(item)}>
                        {item}%
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Name</Label>
              <Input value={name} onChange={(event) => setName(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Subject</Label>
              <Input
                ref={subjectRef}
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                placeholder="An update for {{company_name}}"
              />
              <TemplateVariableButtons
                fieldLabel="subject"
                onInsert={(token) => insertVariable(subjectRef.current, subject, token, setSubject)}
              />
            </div>
            <div className="space-y-2">
              <Label>Message</Label>
              <EmailBodyEditor ref={bodyRef} value={body} document={bodyDocument} maxLength={10000}
                onChange={(text, document) => { setBody(text); setBodyDocument(document); }} />
              <TemplateVariableButtons
                fieldLabel="message"
                onInsert={(token) => bodyRef.current?.insertToken(token)}
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={active} onCheckedChange={(value) => setActive(value === true)} />
              Active and available for sending
            </label>
            <div className="flex justify-between">
              <Button variant="ghost" onClick={reset}>
                New template
              </Button>
              <Button
                disabled={!productId || !name.trim() || !subject.trim() || !body.trim()}
                onClick={async () => {
                  try {
                    await page.saveTemplate({
                      templateId: editingId ? (editingId as never) : undefined,
                      productId: productId as never,
                      probability:
                        probability === "any" ? undefined : (Number(probability) as never),
                      name,
                      subject,
                      body,
                      bodyDocument,
                      active,
                    });
                    toast.success(editingId ? "Template updated" : "Template created");
                    reset();
                  } catch (error) {
                    toast.error("Template not saved", { description: friendlyError(error) });
                  }
                }}
              >
                {editingId ? "Save changes" : "Create template"}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function TemplateVariableButtons({
  fieldLabel,
  onInsert,
}: {
  fieldLabel: string;
  onInsert: (token: string) => void;
}) {
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        Insert a variable into the {fieldLabel} at the cursor:
      </p>
      <div className="flex flex-wrap gap-2">
        {FORECAST_TEMPLATE_VARIABLES.map((variable) => (
          <Button
            key={variable.name}
            type="button"
            size="sm"
            variant="outline"
            className="h-7 rounded-full px-3 text-xs font-normal"
            title={`Insert ${variable.token}`}
            onClick={() => onInsert(variable.token)}
          >
            {variable.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
