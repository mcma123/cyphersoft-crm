import { useRef, useState } from "react";
import { AlertCircle, CheckCircle2, FileText, LoaderCircle, Upload } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { formatCurrency } from "@/core/utils/money";
import {
  parseLegacyQuotePdfFile,
  type ApprovedPdfQuoteImportPayload,
  type LegacyQuotePdf,
} from "@/features/quotes/application/legacy-quote-pdf";

type ImportResult = {
  quoteNumber: string;
  organizationName: string;
  createdOrganization: boolean;
  createdProducts: string[];
};

type ImportEntry = {
  id: string;
  fileName: string;
  status: "reading" | "importing" | "imported" | "error";
  parsed?: LegacyQuotePdf;
  error?: string;
  result?: ImportResult;
};

function importPayload(parsed: LegacyQuotePdf): ApprovedPdfQuoteImportPayload {
  return {
    legacyQuoteNumber: parsed.legacyQuoteNumber,
    quoteDate: parsed.quoteDate,
    organizationName: parsed.suggestedOrganizationName,
    contactName: parsed.contactName || undefined,
    taxRatePercent: parsed.taxRatePercent,
    subtotalZar: parsed.subtotalZar,
    taxZar: parsed.taxZar,
    shippingZar: parsed.shippingZar,
    grandTotalZar: parsed.grandTotalZar,
    discountZar: parsed.discountZar || undefined,
    items: parsed.items.map((item) => ({
      sourceDescription: item.sourceDescription,
      quantity: item.quantity,
      unitPriceZar: item.unitPriceZar,
    })),
  };
}

export function QuotePdfImportDialog({
  onImport,
}: {
  onImport: (payload: ApprovedPdfQuoteImportPayload) => Promise<ImportResult>;
}) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<ImportEntry[]>([]);
  const [isWorking, setIsWorking] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function reset() {
    setEntries([]);
    setIsWorking(false);
    if (inputRef.current) inputRef.current.value = "";
  }

  function updateEntry(id: string, patch: Partial<ImportEntry>) {
    setEntries((current) =>
      current.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)),
    );
  }

  async function parseAndImport(files: File[]) {
    if (!files.length) return;
    if (files.length > 50) {
      toast.error("Select at most 50 PDFs at a time.");
      return;
    }

    const batch = files.map((file) => ({
      file,
      entry: {
        id: `${file.name}-${file.size}-${file.lastModified}-${Math.random()}`,
        fileName: file.name,
        status: "reading" as const,
      },
    }));
    setEntries(batch.map(({ entry }) => entry));
    setIsWorking(true);
    let imported = 0;
    let failed = 0;

    for (const { file, entry } of batch) {
      if (file.size > 10 * 1024 * 1024) {
        failed += 1;
        updateEntry(entry.id, { status: "error", error: "The PDF is larger than 10 MB." });
        continue;
      }
      try {
        const parsed = await parseLegacyQuotePdfFile(file);
        updateEntry(entry.id, { parsed, status: "importing" });
        const result = await onImport(importPayload(parsed));
        imported += 1;
        updateEntry(entry.id, { parsed, result, status: "imported", error: undefined });
      } catch (error) {
        failed += 1;
        updateEntry(entry.id, {
          status: "error",
          error: error instanceof Error ? error.message : "The PDF could not be imported.",
        });
      }
    }

    setIsWorking(false);
    if (imported) {
      toast.success(`${imported} approved quote${imported === 1 ? "" : "s"} imported`, {
        description: "Organizations and products were matched automatically.",
      });
    }
    if (failed) {
      toast.error(`${failed} PDF${failed === 1 ? "" : "s"} could not be imported`, {
        description: "Review the file errors in the import window.",
      });
    }
  }

  const importedCount = entries.filter((entry) => entry.status === "imported").length;
  const failedCount = entries.filter((entry) => entry.status === "error").length;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next && !isWorking) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="gap-1.5">
          <Upload className="h-3.5 w-3.5" /> Import approved PDFs
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import approved legacy quotes</DialogTitle>
          <DialogDescription>
            Select quote or estimate PDFs and they will import immediately. Organizations and products are
            matched automatically; missing organizations are created as prospects and missing products as
            draft, on-request catalog items. Invoices and pro-formas are rejected.
          </DialogDescription>
        </DialogHeader>

        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          multiple
          className="hidden"
          onChange={(event) => void parseAndImport(Array.from(event.target.files ?? []))}
        />

        {!entries.length ? (
          <button
            type="button"
            className="flex min-h-48 w-full flex-col items-center justify-center rounded-lg border border-dashed p-8 text-center hover:bg-muted/30"
            onClick={() => inputRef.current?.click()}
          >
            <FileText className="h-9 w-9 text-muted-foreground" />
            <span className="mt-3 font-medium">Select quote PDFs to import</span>
            <span className="mt-1 text-xs text-muted-foreground">
              Automatic import / up to 50 files / 10 MB each
            </span>
          </button>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                {entries.length} selected / {importedCount} imported / {failedCount} failed
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => inputRef.current?.click()}
                disabled={isWorking}
              >
                Import another batch
              </Button>
            </div>

            {entries.map((entry) => (
              <div key={entry.id} className="rounded-lg border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-medium">{entry.fileName}</div>
                    {entry.parsed ? (
                      <div className="mt-1 text-xs text-muted-foreground">
                        Legacy #{entry.parsed.legacyQuoteNumber} / {entry.parsed.quoteDate} /{" "}
                        {entry.parsed.items.length} line
                        {entry.parsed.items.length === 1 ? "" : "s"} /{" "}
                        {formatCurrency(entry.parsed.grandTotalZar)}
                      </div>
                    ) : null}
                  </div>
                  {entry.status === "imported" ? (
                    <Badge className="gap-1">
                      <CheckCircle2 className="h-3 w-3" /> Imported as {entry.result?.quoteNumber}
                    </Badge>
                  ) : entry.status === "error" ? (
                    <Badge variant="destructive">Failed</Badge>
                  ) : (
                    <Badge variant="secondary" className="gap-1">
                      <LoaderCircle className="h-3 w-3 animate-spin" />
                      {entry.status === "reading" ? "Reading" : "Matching and importing"}
                    </Badge>
                  )}
                </div>

                {entry.error ? (
                  <div className="mt-3 flex gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{entry.error}</span>
                  </div>
                ) : null}

                {entry.result ? (
                  <div className="mt-3 rounded-md bg-muted/40 p-3 text-sm">
                    <div>
                      Organization: <span className="font-medium">{entry.result.organizationName}</span>
                      {entry.result.createdOrganization ? " (created automatically)" : " (matched)"}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {entry.result.createdProducts.length
                        ? `${entry.result.createdProducts.length} missing product${entry.result.createdProducts.length === 1 ? " was" : "s were"} created automatically as draft catalog items.`
                        : "All products matched the existing catalog automatically."}
                    </div>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={isWorking}>
            {isWorking ? "Importing..." : "Close"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
