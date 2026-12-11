import { useRef, useState } from "react";
import { Download, FileText, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatFileSize, useEmailAttachments } from "@/hooks/use-email-attachments";
import { readableErrorMessage } from "@/lib/archive-error-toast";

function errorMessage(error: unknown) {
  return readableErrorMessage(error, "The price list could not be updated.");
}

export function PriceListPanel() {
  const attachments = useEmailAttachments();
  const fileInput = useRef<HTMLInputElement>(null);
  const [isBusy, setIsBusy] = useState(false);

  if (attachments.isLoading) {
    return <Card className="p-6 text-sm text-muted-foreground">Loading price list...</Card>;
  }

  const { priceList } = attachments;

  async function replace(file: File | undefined) {
    if (!file) return;
    setIsBusy(true);
    try {
      await attachments.uploadPriceList(file);
      toast.success("Price list updated", {
        description: "Bulk emails can now attach the new price list.",
      });
    } catch (error) {
      toast.error("Upload failed", { description: errorMessage(error) });
    } finally {
      setIsBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function remove() {
    setIsBusy(true);
    try {
      await attachments.removePriceList();
      toast.success("Price list removed");
    } catch (error) {
      toast.error("Remove failed", { description: errorMessage(error) });
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <Card className="p-6">
      <h2 className="text-base font-semibold">Price list</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        The shared price list sales users can attach when emailing selected records.
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-3 rounded-lg border p-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
          <FileText className="h-5 w-5" />
        </div>
        {priceList ? (
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{priceList.name}</div>
            <div className="text-xs text-muted-foreground">
              {formatFileSize(priceList.size)} · uploaded by {priceList.uploadedByName} on{" "}
              {new Date(priceList.updatedAt).toLocaleDateString("en-ZA")}
            </div>
          </div>
        ) : (
          <div className="flex-1 text-sm text-muted-foreground">No price list uploaded yet.</div>
        )}
        {attachments.priceListUrl ? (
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <a href={attachments.priceListUrl} target="_blank" rel="noreferrer">
              <Download className="h-3.5 w-3.5" />
              Download
            </a>
          </Button>
        ) : null}
      </div>

      {attachments.canManagePriceList ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <input
            ref={fileInput}
            type="file"
            className="hidden"
            accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg"
            onChange={(event) => void replace(event.target.files?.[0])}
          />
          <Button size="sm" className="gap-1.5" disabled={isBusy} onClick={() => fileInput.current?.click()}>
            <Upload className="h-3.5 w-3.5" />
            {priceList ? "Replace price list" : "Upload price list"}
          </Button>
          {priceList ? (
            <Button variant="outline" size="sm" className="gap-1.5" disabled={isBusy} onClick={() => void remove()}>
              <Trash2 className="h-3.5 w-3.5" />
              Remove
            </Button>
          ) : null}
          <p className="w-full text-xs text-muted-foreground">
            PDF, Word, Excel, CSV, PNG, or JPEG up to 10 MB. Replacing keeps earlier sends intact.
          </p>
        </div>
      ) : (
        <p className="mt-4 text-xs text-muted-foreground">
          Administrators and sales managers can replace the price list.
        </p>
      )}
    </Card>
  );
}
