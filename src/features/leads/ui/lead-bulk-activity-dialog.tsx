import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DEMO_OUTCOMES, DEMO_TYPES } from "@/features/demos/domain/demo";
import { todayDateKey } from "@/features/demos/ui/demo-workflow";

export type LeadBulkActivityInput = {
  activityDate: string;
  callMade: boolean;
  demoCompleted?: { type: string; productLabel: string; outcome: string };
};

// Leads bulk "Log activity": a call and/or a completed (impromptu) demo for every selected lead,
// on a date that can be backdated but never in the future.
export function LeadBulkActivityDialog({
  open,
  selectedCount,
  canLogDemo,
  noun = "lead",
  onOpenChange,
  onApply,
}: {
  open: boolean;
  selectedCount: number;
  canLogDemo: boolean;
  noun?: "lead" | "deal";
  onOpenChange: (open: boolean) => void;
  onApply: (input: LeadBulkActivityInput) => Promise<void>;
}) {
  const today = todayDateKey();
  const [activityDate, setActivityDate] = useState(today);
  const [callMade, setCallMade] = useState(true);
  const [demoCompleted, setDemoCompleted] = useState(false);
  const [type, setType] = useState<string>("Online");
  const [productLabel, setProductLabel] = useState("");
  const [outcome, setOutcome] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setActivityDate(todayDateKey());
    setCallMade(true);
    setDemoCompleted(false);
    setType("Online");
    setProductLabel("");
    setOutcome("");
  }, [open]);

  const demoReady = !demoCompleted || (Boolean(productLabel.trim()) && Boolean(outcome) && Boolean(type));
  const canApply =
    !saving && (callMade || demoCompleted) && demoReady && Boolean(activityDate) && activityDate <= today;

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            Log activity for {selectedCount} {noun}
            {selectedCount === 1 ? "" : "s"}
          </DialogTitle>
          <DialogDescription>
            Adds the same activity to every selected {noun}. Calls move it to Contacted (10%);
            a completed demo moves it to Demo given (20%), is recorded as a Completed demo in Demos, and
            counts in Demos completed.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="bulk-activity-date">Date of the activity</Label>
            <Input
              id="bulk-activity-date"
              type="date"
              max={today}
              value={activityDate}
              onChange={(event) => setActivityDate(event.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={callMade} onCheckedChange={(checked) => setCallMade(checked === true)} />
            Call made (one call per {noun})
          </label>
          <label className={`flex items-center gap-2 text-sm ${canLogDemo ? "" : "opacity-50"}`}>
            <Checkbox
              checked={demoCompleted}
              disabled={!canLogDemo}
              onCheckedChange={(checked) => setDemoCompleted(checked === true)}
            />
            Demo completed (an impromptu demo per {noun})
          </label>
          {demoCompleted ? (
            <div className="grid gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label>Type</Label>
                <Select value={type} onValueChange={setType}>
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DEMO_TYPES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>Outcome</Label>
                <Select value={outcome} onValueChange={setOutcome}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="How did it go?" />
                  </SelectTrigger>
                  <SelectContent>
                    {DEMO_OUTCOMES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="bulk-activity-product">Product</Label>
                <Input
                  id="bulk-activity-product"
                  value={productLabel}
                  onChange={(event) => setProductLabel(event.target.value)}
                  placeholder="Product demonstrated"
                />
              </div>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!canApply}
            onClick={() => {
              setSaving(true);
              void onApply({
                activityDate,
                callMade,
                demoCompleted: demoCompleted
                  ? { type, productLabel: productLabel.trim(), outcome }
                  : undefined,
              })
                .then(() => onOpenChange(false))
                .catch(() => undefined)
                .finally(() => setSaving(false));
            }}
          >
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            Log activity
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
