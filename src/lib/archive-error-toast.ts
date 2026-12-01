import { ConvexError } from "convex/values";
import { toast } from "sonner";

// Server refusals carry their user-facing text in ConvexError.data; strip transport noise otherwise.
export function readableErrorMessage(error: unknown, fallback: string) {
  if (error instanceof ConvexError && typeof error.data === "string" && error.data.trim()) {
    return error.data.trim();
  }
  if (error instanceof Error && error.message) {
    const uncaught = error.message.match(/Uncaught (?:ConvexError|Error): ([\s\S]*?)(?:\n\s+at |$)/);
    return (uncaught?.[1] ?? error.message).trim();
  }
  return fallback;
}

// Explains why an archive/restore was refused. Ownership refusals get a clear title and stay
// on screen long enough to read which records belong to someone else.
export function showArchiveErrorToast(error: unknown, options: { archived: boolean; fallback: string }) {
  const message = readableErrorMessage(error, options.fallback);
  const ownershipRefusal = /belongs? to someone else/.test(message);
  const verb = options.archived ? "archive" : "restore";
  toast.error(
    ownershipRefusal
      ? `Can't ${verb}: some selected records aren't yours`
      : `${options.archived ? "Archive" : "Restore"} failed`,
    {
      description: message,
      duration: ownershipRefusal ? 15_000 : 8_000,
      closeButton: true,
    },
  );
}
