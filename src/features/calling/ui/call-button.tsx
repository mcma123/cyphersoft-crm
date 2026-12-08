import { useState } from "react";
import { ChevronDown, LoaderCircle, Phone, PhoneCall } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  CALL_OUTCOMES,
  callLogNote,
  dialableNumbers,
  type CallOutcome,
  type DialableNumber,
} from "../../../../convex/callLog.lib";

/**
 * "Call" + "Log call" for a lead or contact. Call opens the computer's dialler (tel: link: 3CX,
 * a softphone, Teams or Phone Link) and then asks how the call went; Log call records a call made
 * some other way. Saving logs exactly one call with the outcome and note.
 */
export function CallActions({
  numbers,
  recordName,
  disabled,
  disabledReason,
  onLogCall,
}: {
  numbers: Array<{ label: string; value?: string | null }>;
  recordName: string;
  disabled?: boolean;
  disabledReason?: string;
  /** Saves one call with this note; resolves true when it was logged. */
  onLogCall: (note: string) => Promise<boolean>;
}) {
  const dialable = dialableNumbers(numbers);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialed, setDialed] = useState<DialableNumber | null>(null);

  function dial(number: DialableNumber) {
    setDialed(number);
    // Hand the number to the dialler, then ask how it went.
    window.location.href = number.href;
    setDialogOpen(true);
  }

  const noNumber = dialable.length === 0;
  const callTitle = disabled ? disabledReason : noNumber ? "Add a phone or mobile number to call." : "Call from this computer";

  return (
    <>
      {dialable.length > 1 && !disabled ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" className="gap-2" title={callTitle}>
              <PhoneCall className="h-4 w-4" /> Call <ChevronDown className="h-3.5 w-3.5 opacity-70" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {dialable.map((number) => (
              <DropdownMenuItem key={number.href} onSelect={() => dial(number)}>
                <Phone className="mr-2 h-4 w-4" />
                {number.label}: {number.value}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <Button
          type="button"
          className="gap-2"
          disabled={disabled || noNumber}
          title={callTitle}
          onClick={() => dialable[0] && dial(dialable[0])}
        >
          <PhoneCall className="h-4 w-4" /> Call
        </Button>
      )}
      <Button
        type="button"
        variant="outline"
        className="gap-2"
        disabled={disabled}
        title={disabled ? disabledReason : "Log a call made from your phone"}
        onClick={() => {
          setDialed(null);
          setDialogOpen(true);
        }}
      >
        <Phone className="h-4 w-4" /> Log call
      </Button>
      <LogCallDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        recordName={recordName}
        number={dialed}
        onSave={onLogCall}
      />
    </>
  );
}

function LogCallDialog({
  open,
  onOpenChange,
  recordName,
  number,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recordName: string;
  number: DialableNumber | null;
  onSave: (note: string) => Promise<boolean>;
}) {
  const [outcome, setOutcome] = useState<CallOutcome>("connected");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  function reset() {
    setOutcome("connected");
    setNote("");
  }

  async function save() {
    setSaving(true);
    const ok = await onSave(callLogNote({ outcome, note, number: number?.value }));
    setSaving(false);
    if (ok) {
      reset();
      onOpenChange(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{number ? `Calling ${recordName}` : `Log a call with ${recordName}`}</DialogTitle>
          <DialogDescription>
            {number
              ? `Your dialler should be ringing ${number.value}. When the call ends, say how it went.`
              : "Record a call you made from your phone. It counts in your calls for today."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>How did it go?</Label>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Call outcome">
              {CALL_OUTCOMES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={outcome === option.value}
                  onClick={() => setOutcome(option.value)}
                  className={cn(
                    "rounded-md border px-3 py-2 text-left text-sm transition-colors",
                    outcome === option.value
                      ? "border-primary bg-primary/10 font-medium text-primary"
                      : "hover:bg-muted",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="call-note">Notes (optional)</Label>
            <Textarea
              id="call-note"
              rows={3}
              maxLength={4000}
              placeholder="What was discussed, what's next…"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {number ? "Don't log it" : "Cancel"}
          </Button>
          <Button disabled={saving} onClick={() => void save()}>
            {saving ? <LoaderCircle className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            Save call
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
