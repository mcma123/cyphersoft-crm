import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ArrowDown, ArrowUp, Check, ListChecks, Loader2, Lock, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { SYSTEM_DROPDOWNS, type DropdownField } from "../../../../convex/dropdownOptions.lib";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { Badge } from "@/components/ui/badge";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type FieldSettings = {
  field: DropdownField;
  label: string;
  modules: string;
  description: string;
  options: Array<{ name: string; locked: boolean; usage: number }>;
  unlistedUsage: number;
};

function useRun() {
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await action();
      toast.success(success);
      return true;
    } catch (error) {
      toast.error("Couldn't save", { description: readableErrorMessage(error, "Please try again.") });
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

const records = (count: number) => `${count.toLocaleString()} record${count === 1 ? "" : "s"}`;

// Settings > Dropdown fields: admins and sales managers add, rename, reorder, and delete the options
// of every user-managed dropdown. Rules and record rewrites live in convex/dropdownOptions.ts.
export function DropdownSettingsPanel() {
  const fields = useQuery(api.dropdownOptions.getDropdownSettings);
  const [selected, setSelected] = useState<DropdownField>("tag");
  const field = fields?.find((item) => item.field === selected);

  return (
    <div className="space-y-4">
      <Card className="p-6">
        <div className="flex items-start gap-3">
          <ListChecks className="mt-0.5 h-5 w-5 text-primary" />
          <div>
            <h2 className="text-base font-semibold">Dropdown fields</h2>
            <p className="text-sm text-muted-foreground">
              Add, rename, reorder, and delete the options people pick from. Renaming an option updates every
              record and saved view that uses it.
            </p>
          </div>
        </div>
        {fields === undefined ? (
          <div className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading dropdown fields…
          </div>
        ) : (
          <div className="mt-5 grid gap-4 md:grid-cols-[220px_1fr]">
            <nav className="space-y-0.5">
              {fields.map((item) => (
                <button
                  key={item.field}
                  type="button"
                  onClick={() => setSelected(item.field)}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm transition ${
                    selected === item.field ? "bg-primary/10 font-medium text-primary" : "hover:bg-muted"
                  }`}
                >
                  <span>
                    <span className="block">{item.label}</span>
                    <span className="block text-xs font-normal text-muted-foreground">{item.modules}</span>
                  </span>
                  <Badge variant="secondary">{item.options.length}</Badge>
                </button>
              ))}
            </nav>
            {field ? <FieldOptions key={field.field} field={field} /> : null}
          </div>
        )}
      </Card>

      <Card className="p-6">
        <div className="flex items-start gap-3">
          <Lock className="mt-0.5 h-4 w-4 text-muted-foreground" />
          <div>
            <h3 className="text-sm font-semibold">System-controlled dropdowns</h3>
            <p className="text-xs text-muted-foreground">
              These lists drive CRM behaviour, so they can't be edited here.
            </p>
          </div>
        </div>
        <ul className="mt-3 divide-y text-sm">
          {SYSTEM_DROPDOWNS.map((item) => (
            <li key={item.label} className="py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium">{item.label}</span>
                <span className="text-xs text-muted-foreground">{item.modules}</span>
              </div>
              <p className="text-xs text-muted-foreground">{item.reason}</p>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function FieldOptions({ field }: { field: FieldSettings }) {
  const addOption = useMutation(api.dropdownOptions.addOption);
  const moveOption = useMutation(api.dropdownOptions.moveOption);
  const { busy, run } = useRun();
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<FieldSettings["options"][number] | null>(null);

  async function add() {
    const name = newName.trim();
    if (!name) return;
    if (await run(() => addOption({ field: field.field, name }), `Added "${name}".`)) setNewName("");
  }

  return (
    <div className="min-w-0 space-y-3">
      <div>
        <h3 className="text-sm font-semibold">{field.label}</h3>
        <p className="text-xs text-muted-foreground">{field.description}</p>
      </div>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <Input
          value={newName}
          onChange={(event) => setNewName(event.target.value)}
          placeholder={`New ${field.label.toLowerCase()} option`}
          maxLength={80}
          disabled={busy}
          aria-label={`New ${field.label} option`}
        />
        <Button type="submit" disabled={busy || !newName.trim()} className="gap-1.5">
          <Plus className="h-4 w-4" /> Add
        </Button>
      </form>

      {field.options.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          No options yet. Add the first one above.
        </p>
      ) : (
        <ul className="divide-y rounded-md border">
          {field.options.map((option, index) => (
            <li key={option.name} className="flex items-center gap-2 px-3 py-2">
              {editing === option.name ? (
                <RenameRow field={field.field} name={option.name} onDone={() => setEditing(null)} />
              ) : (
                <>
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {option.name}
                    {option.locked ? (
                      <span
                        className="ml-2 inline-flex items-center gap-1 text-xs text-muted-foreground"
                        title="Used by the system (e.g. Google Ads and Meta lead forms), so it can't be renamed or deleted."
                      >
                        <Lock className="h-3 w-3" /> System
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">{records(option.usage)}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    aria-label={`Move ${option.name} up`}
                    disabled={busy || index === 0}
                    onClick={() => void run(() => moveOption({ field: field.field, name: option.name, direction: "up" }), "Order saved.")}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    aria-label={`Move ${option.name} down`}
                    disabled={busy || index === field.options.length - 1}
                    onClick={() => void run(() => moveOption({ field: field.field, name: option.name, direction: "down" }), "Order saved.")}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    aria-label={`Rename ${option.name}`}
                    disabled={busy || option.locked}
                    onClick={() => setEditing(option.name)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-destructive hover:text-destructive"
                    aria-label={`Delete ${option.name}`}
                    disabled={busy || option.locked}
                    onClick={() => setDeleting(option)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {field.unlistedUsage > 0 ? (
        <p className="text-xs text-muted-foreground">
          {records(field.unlistedUsage)} still hold an older value that isn't in this list. They keep it until edited.
        </p>
      ) : null}

      <DeleteOptionDialog
        field={field}
        option={deleting}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}

function RenameRow({ field, name, onDone }: { field: DropdownField; name: string; onDone: () => void }) {
  const renameOption = useMutation(api.dropdownOptions.renameOption);
  const { busy, run } = useRun();
  const [value, setValue] = useState(name);
  async function save() {
    const to = value.trim();
    if (!to || to === name) return onDone();
    if (await run(() => renameOption({ field, from: name, to }), `Renamed to "${to}".`)) onDone();
  }
  return (
    <form
      className="flex flex-1 items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Input
        autoFocus
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => event.key === "Escape" && onDone()}
        maxLength={80}
        disabled={busy}
        className="h-8"
        aria-label={`New name for ${name}`}
      />
      <Button type="submit" size="icon" className="h-8 w-8" disabled={busy} aria-label="Save name">
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
      </Button>
      <Button type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={busy} onClick={onDone} aria-label="Cancel rename">
        <X className="h-3.5 w-3.5" />
      </Button>
    </form>
  );
}

function DeleteOptionDialog({
  field,
  option,
  onClose,
}: {
  field: FieldSettings;
  option: FieldSettings["options"][number] | null;
  onClose: () => void;
}) {
  const deleteOption = useMutation(api.dropdownOptions.deleteOption);
  const { busy, run } = useRun();
  const [mode, setMode] = useState<"move" | "keep">("move");
  const [replaceWith, setReplaceWith] = useState("");
  const others = field.options.filter((item) => item.name !== option?.name).map((item) => item.name);

  useEffect(() => {
    if (!option) return;
    setMode(option.usage > 0 && others.length ? "move" : "keep");
    setReplaceWith("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [option?.name]);

  if (!option) return null;
  const inUse = option.usage > 0;
  const moving = inUse && mode === "move";

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete "{option.name}"?</DialogTitle>
          <DialogDescription>
            {inUse
              ? `${records(option.usage)} use this ${field.label.toLowerCase()} option.`
              : `No records use this ${field.label.toLowerCase()} option.`}
          </DialogDescription>
        </DialogHeader>
        {inUse ? (
          <RadioGroup value={mode} onValueChange={(value) => setMode(value as "move" | "keep")} className="space-y-3">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <RadioGroupItem value="move" id="delete-move" disabled={!others.length} />
                <Label htmlFor="delete-move">Move those records to another option</Label>
              </div>
              {mode === "move" ? (
                <Select value={replaceWith} onValueChange={setReplaceWith}>
                  <SelectTrigger aria-label="Move records to">
                    <SelectValue placeholder="Choose an option" />
                  </SelectTrigger>
                  <SelectContent>
                    {others.map((name) => (
                      <SelectItem key={name} value={name}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
            </div>
            <div className="flex items-start gap-2">
              <RadioGroupItem value="keep" id="delete-keep" className="mt-0.5" />
              <Label htmlFor="delete-keep" className="font-normal leading-snug">
                <span className="font-medium">Leave records unchanged</span>
                <span className="block text-xs text-muted-foreground">
                  They keep "{option.name}" until someone edits them.
                </span>
              </Label>
            </div>
          </RadioGroup>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={busy || (moving && !replaceWith)}
            onClick={async () => {
              const ok = await run(
                () =>
                  deleteOption({
                    field: field.field,
                    name: option.name,
                    ...(moving ? { replaceWith } : {}),
                  }),
                moving ? `Deleted "${option.name}" and moved its records to "${replaceWith}".` : `Deleted "${option.name}".`,
              );
              if (ok) onClose();
            }}
          >
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Delete option
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
