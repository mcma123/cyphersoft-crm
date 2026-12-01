import { useRef, useState } from "react";
import * as XLSX from "xlsx";
import { Upload, FileSpreadsheet, CheckCircle2, AlertCircle } from "lucide-react";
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
import { parseSpreadsheetRows } from "@/components/spreadsheet-import";
import { toast } from "sonner";

type Props = {
  entityLabel: string; // e.g. "organizations", "contacts"
  expectedColumns: string[]; // suggested headers shown in template
  acceptedHeaders?: string[];
  minimumHeaderMatches?: number;
  onImport?: (rows: Record<string, unknown>[]) => Promise<unknown> | unknown;
};

type ImportResult = {
  created?: number;
  updated?: number;
  duplicates?: number;
  skipped?: number;
  organizationsCreated?: number;
  conflicts?: number;
};

function isImportResult(value: unknown): value is ImportResult {
  if (!value || typeof value !== "object") return false;
  const result = value as ImportResult;
  return [result.created, result.updated, result.duplicates].some(
    (count) => typeof count === "number" && Number.isFinite(count),
  );
}

function importDescription(result: unknown) {
  if (!isImportResult(result)) {
    return "Records were sent to the backend import flow.";
  }

  const parts: string[] = [];
  if (typeof result.created === "number") parts.push(`${result.created} created`);
  if (typeof result.updated === "number" && result.updated > 0) {
    parts.push(`${result.updated} updated`);
  }
  if (typeof result.duplicates === "number" && result.duplicates > 0) {
    parts.push(`${result.duplicates} duplicate${result.duplicates === 1 ? "" : "s"} skipped`);
  }
  if (typeof result.skipped === "number" && result.skipped > 0) {
    parts.push(`${result.skipped} invalid row${result.skipped === 1 ? "" : "s"} skipped`);
  }
  if (typeof result.organizationsCreated === "number" && result.organizationsCreated > 0) {
    parts.push(
      `${result.organizationsCreated} organization${result.organizationsCreated === 1 ? "" : "s"} created`,
    );
  }
  if (typeof result.conflicts === "number" && result.conflicts > 0) {
    parts.push(`${result.conflicts} conflicting match${result.conflicts === 1 ? "" : "es"} skipped`);
  }
  return `${parts.join(", ")}.`;
}

export function ImportDataButton({
  entityLabel,
  expectedColumns,
  acceptedHeaders,
  minimumHeaderMatches = 1,
  onImport,
}: Props) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [source, setSource] = useState<{ sheetName: string; headerRowNumber: number } | null>(null);
  const [error, setError] = useState<string>("");
  const [isImporting, setIsImporting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function reset() {
    setRows(null);
    setFileName("");
    setSource(null);
    setError("");
    if (inputRef.current) inputRef.current.value = "";
  }

  async function handleFile(file: File) {
    setError("");
    setFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const parsed = parseSpreadsheetRows(wb, {
        acceptedHeaders: acceptedHeaders ?? expectedColumns,
        minimumHeaderMatches,
        fallbackToFirstSheet: acceptedHeaders === undefined,
      });
      if (!parsed.rows.length) {
        setError("No rows found in the file.");
        setRows(null);
        setSource(null);
        return;
      }
      setRows(parsed.rows);
      setSource({ sheetName: parsed.sheetName, headerRowNumber: parsed.headerRowNumber });
    } catch (e) {
      console.error(e);
      setError(
        e instanceof Error && e.message.startsWith("Could not find a recognizable header row")
          ? e.message
          : "Could not parse file. Please upload a valid CSV or Excel file.",
      );
      setRows(null);
      setSource(null);
    }
  }

  function downloadTemplate() {
    const ws = XLSX.utils.aoa_to_sheet([expectedColumns]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, entityLabel);
    XLSX.writeFile(wb, `${entityLabel}-template.csv`, { bookType: "csv" });
  }

  async function confirmImport() {
    if (!rows) return;
    try {
      setIsImporting(true);
      const result = await onImport?.(rows);
      toast.success(`Import complete: ${entityLabel}`, {
        description: importDescription(result),
      });
      setOpen(false);
      reset();
    } catch (importError) {
      console.error(importError);
      toast.error(`Could not import ${entityLabel}`, {
        description:
          importError instanceof Error
            ? importError.message
            : "Please review the file and try again.",
      });
    } finally {
      setIsImporting(false);
    }
  }

  const previewCols = rows && rows.length > 0 ? Object.keys(rows[0]).slice(0, 5) : [];

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="gap-1.5">
          <Upload className="h-3.5 w-3.5" /> Import
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import {entityLabel} from CSV or Excel</DialogTitle>
          <DialogDescription>
            Upload a .csv, .xlsx, or .xls file. Title rows above the column headers are supported.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-lg border border-dashed p-6 text-center">
            <FileSpreadsheet className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-2 text-sm font-medium">{fileName || "Choose a file to upload"}</p>
            <p className="text-xs text-muted-foreground">CSV, XLSX or XLS · max 10MB</p>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
              }}
            />
            <div className="mt-3 flex justify-center gap-2">
              <Button size="sm" variant="outline" onClick={() => inputRef.current?.click()}>
                Select file
              </Button>
              <Button size="sm" variant="ghost" onClick={downloadTemplate}>
                Download template
              </Button>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <AlertCircle className="h-4 w-4" /> {error}
            </div>
          )}

          {rows && rows.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                Parsed {rows.length} row{rows.length === 1 ? "" : "s"}
                {source
                  ? ` from ${source.sheetName} (headers on row ${source.headerRowNumber})`
                  : ""}{" "}
                · previewing first 5
              </div>
              <div className="max-h-64 overflow-auto rounded-md border">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50">
                    <tr>
                      {previewCols.map((c) => (
                        <th key={c} className="px-2 py-1.5 text-left font-medium">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 5).map((r, i) => (
                      <tr key={i} className="border-t">
                        {previewCols.map((c) => (
                          <td key={c} className="px-2 py-1.5 truncate max-w-[200px]">
                            {String(r[c] ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Suggested columns:</span>{" "}
            {expectedColumns.join(", ")}
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() => {
              setOpen(false);
              reset();
            }}
            disabled={isImporting}
          >
            Cancel
          </Button>
          <Button
            onClick={() => void confirmImport()}
            disabled={!rows || rows.length === 0 || isImporting}
          >
            Import {rows ? `${rows.length} row${rows.length === 1 ? "" : "s"}` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
