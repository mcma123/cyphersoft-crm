import { useRef, useState, ReactNode } from "react";
import { Loader2, Plus } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";

export type FieldDef = {
  name: string;
  label: string;
  type?: "text" | "email" | "tel" | "url" | "number" | "textarea" | "select" | "date" | "time";
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  options?:
    | readonly (string | { label: string; value: string })[]
    | ((values: Record<string, string>) => readonly (string | { label: string; value: string })[]);
  colSpan?: 1 | 2;
};

type Props = {
  title: string;
  description?: string;
  triggerLabel: string;
  fields: FieldDef[];
  onSubmit?: (data: Record<string, string>) => void | Promise<void>;
  triggerIcon?: ReactNode;
  successTitle?: string;
  successDescription?: string;
  initialValues?: Record<string, string>;
};

export function EntityFormDialog({
  title,
  description,
  triggerLabel,
  fields,
  onSubmit,
  triggerIcon,
  successTitle,
  successDescription,
  initialValues,
}: Props) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  // The ref blocks a second submit before React re-renders the disabled button.
  const submittingRef = useRef(false);

  function setField(name: string, val: string) {
    setValues((v) => ({ ...v, [name]: val }));
    if (errors[name]) setErrors((e) => ({ ...e, [name]: "" }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    const next: Record<string, string> = {};
    fields.forEach((f) => {
      const v = (values[f.name] ?? "").trim();
      if (f.required && !v) next[f.name] = `${f.label} is required`;
      if (f.type === "email" && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))
        next[f.name] = "Invalid email";
    });
    if (Object.keys(next).length) {
      setErrors(next);
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit?.(values);
      toast.success(successTitle ?? `${title.replace(/^New /, "")} created`, {
        description: successDescription ?? "Saved to the working set (demo data).",
      });
      setValues({});
      setErrors({});
      setOpen(false);
    } catch (error) {
      const description = error instanceof Error ? error.message : "Unable to save the record.";
      toast.error("Save failed", { description });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function optionValue(option: string | { label: string; value: string }) {
    return typeof option === "string" ? option : option.value;
  }

  function optionLabel(option: string | { label: string; value: string }) {
    return typeof option === "string" ? option : option.label;
  }

  function resolveOptions(field: FieldDef) {
    return typeof field.options === "function" ? field.options(values) : field.options;
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o && submittingRef.current) return;
        setOpen(o);
        if (o) {
          setValues(initialValues ?? {});
          setErrors({});
        } else {
          setValues({});
          setErrors({});
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1.5">
          {triggerIcon ?? <Plus className="h-3.5 w-3.5" />} {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {fields.map((f) => (
              <div
                key={f.name}
                className={f.colSpan === 2 || f.type === "textarea" ? "md:col-span-2" : ""}
              >
                <Label htmlFor={f.name} className="text-xs">
                  {f.label}
                  {f.required && <span className="text-destructive ml-0.5">*</span>}
                </Label>
                {f.type === "textarea" ? (
                  <Textarea
                    id={f.name}
                    placeholder={f.placeholder}
                    value={values[f.name] ?? ""}
                    onChange={(e) => setField(f.name, e.target.value)}
                    className="mt-1"
                    rows={3}
                    disabled={f.disabled}
                  />
                ) : f.type === "select" ? (
                  <Select
                    value={values[f.name] ?? ""}
                    onValueChange={(v) => setField(f.name, v)}
                    disabled={f.disabled}
                  >
                    <SelectTrigger id={f.name} className="mt-1">
                      <SelectValue
                        placeholder={f.placeholder ?? `Select ${f.label.toLowerCase()}`}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {resolveOptions(f)?.map((opt) => (
                        <SelectItem key={optionValue(opt)} value={optionValue(opt)}>
                          {optionLabel(opt)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id={f.name}
                    type={f.type ?? "text"}
                    placeholder={f.placeholder}
                    value={values[f.name] ?? ""}
                    onChange={(e) => setField(f.name, e.target.value)}
                    className="mt-1"
                    disabled={f.disabled}
                  />
                )}
                {errors[f.name] && (
                  <p className="mt-1 text-xs text-destructive">{errors[f.name]}</p>
                )}
              </div>
            ))}
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" disabled={submitting} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting} className="gap-1.5">
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Saving…
                </>
              ) : (
                "Save"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
