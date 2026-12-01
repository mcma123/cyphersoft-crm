import { useState } from "react";
import { useQuery } from "convex/react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { downloadQuoteDocumentPdf } from "./quote-document-pdf";
import { QuoteDocumentPreview, type QuoteDocumentData } from "./quote-document-preview";

// Shared deal-document preview for other modules (Forecast Campaigns, Deals): the quote's invoice
// (a proforma invoice until paid) when one exists, otherwise the quote (`quotes.getLinkedDocumentPreview`,
// same authorization as the Quotes workspace). Export PDF stays on the left, clear of the close button.
export function QuotePreviewDialog({
  quoteId,
  open,
  onOpenChange,
}: {
  quoteId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const document = useQuery(
    api.quotes.getLinkedDocumentPreview,
    open && quoteId ? { quoteId: quoteId as never } : "skip",
  ) as QuoteDocumentData | undefined;
  const [isExporting, setIsExporting] = useState(false);

  async function exportPdf() {
    if (!document) return;
    setIsExporting(true);
    try {
      await downloadQuoteDocumentPdf(document);
      toast.success("PDF downloaded", {
        description: `${document.title} ${document.number} was downloaded as a PDF.`,
      });
    } catch (error) {
      toast.error("Export failed", {
        description: error instanceof Error ? error.message : "Failed to export the PDF.",
      });
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
            closeVariant="prominent"
            className="max-h-[95vh] overflow-y-auto border-none bg-transparent p-0 shadow-none sm:max-w-[1040px]"
          >
        <DialogHeader className="sr-only">
          <DialogTitle>Document preview</DialogTitle>
          <DialogDescription>Preview the quote or invoice linked to this opportunity.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 pb-6">
          <div className="flex justify-start gap-2 px-2">
            <Button
              variant="outline"
              className="gap-1.5 bg-white"
              onClick={() => void exportPdf()}
              disabled={!document || isExporting}
            >
              <Download className="h-3.5 w-3.5" /> {isExporting ? "Exporting..." : "Export PDF"}
            </Button>
          </div>
          {document ? (
            <QuoteDocumentPreview document={document} />
          ) : (
            <Card className="p-10 text-center text-sm text-muted-foreground">Loading preview...</Card>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
