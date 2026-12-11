import { useRef, useState } from "react";
import { Eraser, ImageUp, PenLine, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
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
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { signatureDisplayWidth } from "../../../../convex/emailSignature.lib";
import { SignaturePad, type SignaturePadHandle } from "./signature-pad";
import { imageFileToSignaturePng, useEmailSignature } from "./use-email-signature";
import { readableErrorMessage } from "@/lib/archive-error-toast";

function errorMessage(error: unknown, fallback: string) {
  return readableErrorMessage(error, fallback);
}

/** Self-service email signature: draw or upload an image, preview, remove, and the on/off switch. */
export function SignatureSettingsSection() {
  const { isLoading, signature, saveSignature, setEnabled, removeSignature } = useEmailSignature();
  const padRef = useRef<SignaturePadHandle>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasStrokes, setHasStrokes] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function upload(file: File | undefined) {
    if (!file) return;
    setIsUploading(true);
    try {
      await saveSignature(await imageFileToSignaturePng(file), "uploaded");
      toast.success("Signature image saved", {
        description: signature?.enabled === false
          ? "Turn on the signature switch to add it to your emails."
          : "It will be added to every email you send from the CRM.",
      });
    } catch (error) {
      toast.error("Upload failed", { description: errorMessage(error, "Failed to upload the signature image.") });
    } finally {
      setIsUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function openPad() {
    setHasStrokes(false);
    setIsDrawing(true);
  }

  async function save() {
    setIsSaving(true);
    try {
      const exported = await padRef.current?.exportSignature();
      if (!exported) throw new Error("Draw your signature before saving.");
      await saveSignature(exported);
      toast.success("Signature saved", {
        description: signature?.enabled === false
          ? "Turn on the signature switch to add it to your emails."
          : "It will be added to every email you send from the CRM.",
      });
      setIsDrawing(false);
    } catch (error) {
      toast.error("Save failed", { description: errorMessage(error, "Failed to save the signature.") });
    } finally {
      setIsSaving(false);
    }
  }

  async function toggle(enabled: boolean) {
    setIsToggling(true);
    try {
      await setEnabled(enabled);
      toast.success(enabled ? "Signature turned on" : "Signature turned off", {
        description: enabled
          ? "Your signature will be added to outgoing emails."
          : "Outgoing emails will be sent without your signature.",
      });
    } catch (error) {
      toast.error("Update failed", { description: errorMessage(error, "Failed to update the signature.") });
    } finally {
      setIsToggling(false);
    }
  }

  async function remove() {
    setIsRemoving(true);
    try {
      await removeSignature();
      toast.success("Signature removed", {
        description: "Outgoing emails will be sent without a signature.",
      });
      setConfirmRemove(false);
    } catch (error) {
      toast.error("Remove failed", { description: errorMessage(error, "Failed to remove the signature.") });
    } finally {
      setIsRemoving(false);
    }
  }

  return (
    <Card className="p-6">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <PenLine className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-base font-semibold">Email signature</h2>
          <p className="text-sm text-muted-foreground">
            Draw your signature or upload an image (for example a signature banner). It is added below the
            message in every email you send from the CRM.
          </p>
        </div>
      </div>

      <div className="mt-5 space-y-4">
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading signature...</p>
        ) : (
          <>
            <div className="flex min-h-28 items-center rounded-md border bg-white p-4">
              {signature?.url ? (
                <img
                  src={signature.url}
                  alt="Your saved signature"
                  className="h-auto"
                  style={{
                    width: signatureDisplayWidth(signature),
                    maxWidth: "100%",
                  }}
                />
              ) : (
                <p className="text-sm text-slate-500">
                  {signature ? "The saved signature image could not be loaded." : "No signature yet."}
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={openPad} disabled={isUploading}>
                <PenLine className="mr-2 h-4 w-4" />
                {signature ? "Redraw" : "Draw signature"}
              </Button>
              <Button type="button" variant="outline" disabled={isUploading} onClick={() => fileRef.current?.click()}>
                <ImageUp className="mr-2 h-4 w-4" />
                {isUploading ? "Uploading..." : signature ? "Upload new image" : "Upload image"}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(event) => void upload(event.target.files?.[0])}
              />
              {signature ? (
                <Button type="button" variant="outline" onClick={() => setConfirmRemove(true)}>
                  <Trash2 className="mr-2 h-4 w-4" />
                  Remove
                </Button>
              ) : null}
            </div>

            <div className="flex items-center justify-between gap-4 rounded-md border p-3">
              <Label htmlFor="email-signature-enabled" className="text-sm font-medium">
                Add my signature to outgoing emails
              </Label>
              <Switch
                id="email-signature-enabled"
                checked={Boolean(signature?.enabled)}
                disabled={!signature || isToggling}
                onCheckedChange={(checked) => void toggle(checked)}
              />
            </div>
          </>
        )}
      </div>

      <Dialog open={isDrawing} onOpenChange={(open) => !isSaving && setIsDrawing(open)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{signature ? "Redraw signature" : "Draw signature"}</DialogTitle>
            <DialogDescription>
              Sign inside the box with your mouse, finger, or pen.
            </DialogDescription>
          </DialogHeader>
          {isDrawing ? (
            <SignaturePad ref={padRef} onChange={setHasStrokes} disabled={isSaving} />
          ) : null}
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!hasStrokes || isSaving}
              onClick={() => padRef.current?.undo()}
            >
              <Undo2 className="mr-2 h-4 w-4" />
              Undo
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!hasStrokes || isSaving}
              onClick={() => padRef.current?.clear()}
            >
              <Eraser className="mr-2 h-4 w-4" />
              Clear
            </Button>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSaving} onClick={() => setIsDrawing(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={!hasStrokes || isSaving} onClick={() => void save()}>
              {isSaving ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmRemove} onOpenChange={(open) => !isRemoving && setConfirmRemove(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove your signature?</AlertDialogTitle>
            <AlertDialogDescription>
              Emails you send will no longer include a signature. You can draw or upload a new one at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isRemoving}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={isRemoving}
              onClick={(event) => {
                event.preventDefault();
                void remove();
              }}
            >
              {isRemoving ? "Removing..." : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
