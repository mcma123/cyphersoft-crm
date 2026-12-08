import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { LoaderCircle, Plus, Target, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { readableErrorMessage } from "@/lib/archive-error-toast";

type CriterionDraft = { id?: string; name: string; description: string; weight: number };

/** A starting point managers can edit; nothing is saved until they press Save. */
const STARTER_CRITERIA: CriterionDraft[] = [
  { name: "Built rapport and set an agenda", description: "Greeted warmly, confirmed time and agreed what the call would cover.", weight: 1 },
  { name: "Discovered needs", description: "Asked open questions about the customer's situation, problems and goals before pitching.", weight: 3 },
  { name: "Qualified budget and decision-makers", description: "Found out the budget range, who decides and the buying timeline.", weight: 2 },
  { name: "Presented value, not features", description: "Linked the product to the needs the customer mentioned.", weight: 2 },
  { name: "Handled objections", description: "Acknowledged concerns, asked follow-up questions and answered them clearly.", weight: 2 },
  { name: "Agreed a clear next step", description: "Ended with a specific next step, owner and date (e.g. demo booked, proposal sent by Friday).", weight: 3 },
];

export function PlaybookPanel() {
  const viewer = useQuery(api.conversations.getConversationViewer, {});
  const playbook = useQuery(api.conversations.getActivePlaybook, {});
  const save = useMutation(api.conversations.savePlaybook);
  const [name, setName] = useState("Sales playbook");
  const [instructions, setInstructions] = useState("");
  const [criteria, setCriteria] = useState<CriterionDraft[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (playbook === undefined) return;
    if (playbook) {
      setName(playbook.name);
      setInstructions(playbook.instructions);
      setCriteria(playbook.criteria.map((c) => ({ ...c })));
    } else {
      setCriteria(STARTER_CRITERIA);
    }
  }, [playbook]);

  if (playbook === undefined || viewer === undefined) {
    return <Card className="p-6 text-sm text-muted-foreground">Loading playbook…</Card>;
  }
  const canEdit = viewer.canEditPlaybook;

  function update(index: number, patch: Partial<CriterionDraft>) {
    setCriteria((current) => current.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  }

  async function submit() {
    setSaving(true);
    try {
      await save({ name, instructions, criteria });
      toast.success("Playbook saved. New conversations are scored against it.");
    } catch (error) {
      toast.error(readableErrorMessage(error, "Couldn't save the playbook."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="space-y-5 p-6">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Target className="h-4 w-4" />
        </div>
        <div>
          <h2 className="text-base font-semibold">Sales playbook</h2>
          <p className="text-sm text-muted-foreground">
            Every recorded conversation is scored out of 5 on each criterion; the weight sets how much it counts in the
            total. {canEdit ? "Admins and sales managers can edit this." : "Only admins and sales managers can edit this."}
          </p>
        </div>
      </div>
      {!playbook && canEdit ? (
        <p className="rounded-md bg-muted/60 p-3 text-xs">
          No playbook saved yet. Below is a starter set of criteria; change it to match how your team sells, then save.
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="playbook-name">Name</Label>
          <Input id="playbook-name" value={name} disabled={!canEdit} onChange={(e) => setName(e.target.value)} />
        </div>
        {playbook ? (
          <div className="space-y-2">
            <Label>Version</Label>
            <p className="pt-2 text-sm text-muted-foreground">
              {playbook.version} · saved {new Date(playbook.updatedAt).toLocaleDateString("en-ZA")}
            </p>
          </div>
        ) : null}
      </div>
      <div className="space-y-2">
        <Label htmlFor="playbook-guidance">Guidance for the AI (optional)</Label>
        <Textarea
          id="playbook-guidance"
          rows={3}
          disabled={!canEdit}
          placeholder="e.g. We sell school management software to principals. A good first call always books a demo."
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
        />
      </div>

      <div className="space-y-3">
        <Label>Criteria</Label>
        {criteria.map((criterion, index) => (
          <div key={index} className="space-y-2 rounded-lg border p-3">
            <div className="flex gap-2">
              <Input
                aria-label="Criterion"
                placeholder="What the salesperson should do"
                value={criterion.name}
                disabled={!canEdit}
                onChange={(e) => update(index, { name: e.target.value })}
              />
              <Select
                value={String(criterion.weight)}
                disabled={!canEdit}
                onValueChange={(value) => update(index, { weight: Number(value) })}
              >
                <SelectTrigger className="w-32" aria-label="Weight">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 5].map((w) => (
                    <SelectItem key={w} value={String(w)}>
                      Weight {w}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {canEdit ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Remove criterion"
                  onClick={() => setCriteria((current) => current.filter((_, i) => i !== index))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
            <Textarea
              rows={2}
              placeholder="What good looks like (helps the AI score fairly)"
              value={criterion.description}
              disabled={!canEdit}
              onChange={(e) => update(index, { description: e.target.value })}
            />
          </div>
        ))}
        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={criteria.length >= 25}
              onClick={() => setCriteria((current) => [...current, { name: "", description: "", weight: 1 }])}
            >
              <Plus className="mr-1.5 h-4 w-4" /> Add criterion
            </Button>
            <Button size="sm" disabled={saving || !criteria.some((c) => c.name.trim())} onClick={() => void submit()}>
              {saving ? <LoaderCircle className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Save playbook
            </Button>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
