import { useMemo } from "react";
import {
  ArrowDown,
  ArrowUp,
  CircleStop,
  Clock,
  Copy,
  GitBranch,
  HelpCircle,
  MessageSquare,
  Plus,
  Split,
  Tag,
  Tags,
  Trash2,
  UserCheck,
  UserPlus,
  Variable,
} from "lucide-react";
import {
  BUILTIN_VARIABLES,
  END_TARGET,
  MAX_RULES,
  MAX_STEPS,
  STEP_INFO,
  STEP_TYPES,
  isTerminalStep,
  workflowVariables,
  type ConditionOperator,
  type StepRule,
  type StepType,
  type WorkflowStep,
} from "../../../../convex/automations.lib";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const STEP_ICONS: Record<StepType, typeof MessageSquare> = {
  message: MessageSquare,
  ask: HelpCircle,
  condition: GitBranch,
  delay: Clock,
  add_tag: Tag,
  remove_tag: Tags,
  set_field: Variable,
  split: Split,
  save_lead: UserPlus,
  handoff: UserCheck,
  end: CircleStop,
};

const OPERATOR_LABELS: Record<ConditionOperator, string> = {
  equals: "is",
  not_equals: "is not",
  contains: "contains",
  not_contains: "doesn't contain",
  starts_with: "starts with",
  exists: "was answered",
  not_exists: "wasn't answered",
  greater_than: "is more than",
  less_than: "is less than",
  has_tag: "contact has tag",
  not_has_tag: "contact doesn't have tag",
};

const BUILTIN_LABELS: Record<string, string> = {
  lastMessage: "Their last message",
  "contact.name": "Contact name",
  "contact.phone": "Contact phone",
  "contact.email": "Contact email",
  "contact.handle": "Contact username",
};

const NEXT = "__next";

function newId(prefix = "s") {
  return `${prefix}${Math.random().toString(36).slice(2, 10)}`;
}

function newStep(type: StepType, steps: WorkflowStep[]): WorkflowStep {
  const id = newId();
  switch (type) {
    case "message":
      return { id, type, text: "" };
    case "ask": {
      const used = new Set(workflowVariables(steps).map((v) => v.name));
      let n = 1;
      while (used.has(`answer${n}`)) n++;
      return {
        id,
        type,
        text: "",
        saveAs: `answer${n}`,
        timeoutMinutes: 1440,
        altNext: END_TARGET,
      };
    }
    case "condition":
      return {
        id,
        type,
        rules: [
          {
            id: newId("r"),
            variable: workflowVariables(steps).at(-1)?.name ?? "lastMessage",
            operator: "contains",
            value: "",
          },
        ],
      };
    case "delay":
      return { id, type, delayMinutes: 60 };
    case "split":
      return { id, type, percentage: 50 };
    case "handoff":
      return { id, type, note: "Please follow up on this chat." };
    default:
      return { id, type };
  }
}

function stepSummary(step: WorkflowStep) {
  if (step.type === "message" || step.type === "ask") return step.text?.trim() || "";
  if (step.type === "add_tag" || step.type === "remove_tag") return step.tag ?? "";
  return "";
}

export function StepsEditor({
  steps,
  platform,
  onChange,
}: {
  steps: WorkflowStep[];
  platform: string;
  onChange: (steps: WorkflowStep[]) => void;
}) {
  const variables = useMemo(() => workflowVariables(steps), [steps]);
  const buttonsAllowed = platform === "instagram" || platform === "facebook";

  const update = (index: number, patch: Partial<WorkflowStep>) =>
    onChange(steps.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  const insert = (index: number, type: StepType) => {
    const next = [...steps];
    next.splice(index, 0, newStep(type, steps));
    onChange(next);
  };
  const remove = (index: number) => {
    const removed = steps[index].id;
    // Jumps to the deleted step fall back to "next step".
    const clear = (target?: string) => (target === removed ? undefined : target);
    onChange(
      steps
        .filter((_, i) => i !== index)
        .map((s) => ({
          ...s,
          next: clear(s.next),
          altNext: clear(s.altNext),
          rules: s.rules?.map((r) => ({ ...r, next: clear(r.next) })),
        })),
    );
  };
  const move = (index: number, by: -1 | 1) => {
    const to = index + by;
    if (to < 0 || to >= steps.length) return;
    const next = [...steps];
    [next[index], next[to]] = [next[to], next[index]];
    onChange(next);
  };
  const duplicate = (index: number) => {
    const copy: WorkflowStep = {
      ...steps[index],
      id: newId(),
      rules: steps[index].rules?.map((r) => ({ ...r, id: newId("r") })),
    };
    const next = [...steps];
    next.splice(index + 1, 0, copy);
    onChange(next);
  };

  return (
    <div className="space-y-3">
      <div className="rounded-md bg-muted/60 p-3 text-xs text-muted-foreground">
        Steps run from top to bottom. Any step can jump to a later step or finish; a step can only
        go back to a question (which waits for a reply). Use answers in messages with{" "}
        {"{{answerName}}"}, and the person's name with {"{{contact.name}}"}.
      </div>
      {steps.length === 0 ? (
        <p className="text-sm text-muted-foreground">No steps yet. Add the first one below.</p>
      ) : null}
      <ol className="space-y-3">
        {steps.map((step, index) => {
          const Icon = STEP_ICONS[step.type];
          return (
            <li key={step.id} className="rounded-lg border bg-card">
              <div className="flex items-center gap-2 border-b px-3 py-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                  {index + 1}
                </span>
                <Icon className="h-4 w-4 shrink-0 text-primary" />
                <span className="text-sm font-medium">{STEP_INFO[step.type].label}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                  {stepSummary(step)}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label="Move up"
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label="Move down"
                  disabled={index === steps.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label="Duplicate step"
                  disabled={steps.length >= MAX_STEPS}
                  onClick={() => duplicate(index)}
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-destructive"
                  aria-label="Delete step"
                  onClick={() => remove(index)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
              <div className="space-y-3 p-3">
                <StepFields
                  step={step}
                  index={index}
                  steps={steps}
                  variables={variables}
                  buttonsAllowed={buttonsAllowed}
                  onChange={(patch) => update(index, patch)}
                />
              </div>
              <div className="flex justify-center border-t py-1">
                <AddStepMenu
                  disabled={steps.length >= MAX_STEPS}
                  label="Insert step below"
                  onAdd={(type) => insert(index + 1, type)}
                  compact
                />
              </div>
            </li>
          );
        })}
      </ol>
      <AddStepMenu
        disabled={steps.length >= MAX_STEPS}
        label={steps.length ? "Add a step at the end" : "Add the first step"}
        onAdd={(type) => insert(steps.length, type)}
      />
      {steps.length >= MAX_STEPS ? (
        <p className="text-xs text-muted-foreground">
          You've reached the limit of {MAX_STEPS} steps.
        </p>
      ) : null}
    </div>
  );
}

function AddStepMenu({
  onAdd,
  label,
  disabled,
  compact,
}: {
  onAdd: (type: StepType) => void;
  label: string;
  disabled?: boolean;
  compact?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={compact ? "ghost" : "outline"}
          size="sm"
          disabled={disabled}
          className={compact ? "h-7 text-xs text-muted-foreground" : ""}
        >
          <Plus className="mr-1 h-3.5 w-3.5" /> {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72">
        {STEP_TYPES.map((type) => {
          const Icon = STEP_ICONS[type];
          return (
            <DropdownMenuItem key={type} onSelect={() => onAdd(type)} className="items-start gap-2">
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <div>
                <div className="text-sm">{STEP_INFO[type].label}</div>
                <div className="text-xs text-muted-foreground">{STEP_INFO[type].description}</div>
              </div>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type FieldsProps = {
  step: WorkflowStep;
  index: number;
  steps: WorkflowStep[];
  variables: Array<{ name: string; label: string }>;
  buttonsAllowed: boolean;
  onChange: (patch: Partial<WorkflowStep>) => void;
};

function StepFields({ step, index, steps, variables, buttonsAllowed, onChange }: FieldsProps) {
  const then = (label = "Then") =>
    isTerminalStep(step.type) ? null : (
      <TargetSelect
        label={label}
        value={step.next}
        index={index}
        steps={steps}
        onChange={(next) => onChange({ next })}
      />
    );

  switch (step.type) {
    case "message":
      return (
        <>
          <MessageFields step={step} buttonsAllowed={buttonsAllowed} onChange={onChange} />
          {then()}
        </>
      );
    case "ask":
      return (
        <>
          <MessageFields step={step} buttonsAllowed={buttonsAllowed} onChange={onChange} question />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">Save the answer as</Label>
              <Input
                value={step.saveAs ?? ""}
                maxLength={40}
                placeholder="budget"
                onChange={(e) => onChange({ saveAs: e.target.value.replace(/\s+/g, "_") })}
              />
              <p className="text-[11px] text-muted-foreground">
                Use it later as {`{{${step.saveAs || "name"}}}`}.
              </p>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Wait for a reply up to</Label>
              <MinutesInput
                value={step.timeoutMinutes ?? 1440}
                onChange={(timeoutMinutes) => onChange({ timeoutMinutes })}
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {then("When they answer")}
            <TargetSelect
              label="If they don't reply"
              value={step.altNext}
              index={index}
              steps={steps}
              onChange={(altNext) => onChange({ altNext })}
            />
          </div>
        </>
      );
    case "condition":
      return (
        <ConditionFields
          step={step}
          index={index}
          steps={steps}
          variables={variables}
          onChange={onChange}
        />
      );
    case "delay":
      return (
        <>
          <div className="space-y-1">
            <Label className="text-xs">Wait for</Label>
            <MinutesInput
              value={step.delayMinutes ?? 60}
              onChange={(delayMinutes) => onChange({ delayMinutes })}
            />
          </div>
          {then()}
        </>
      );
    case "add_tag":
    case "remove_tag":
      return (
        <>
          <div className="space-y-1">
            <Label className="text-xs">Tag</Label>
            <Input
              value={step.tag ?? ""}
              maxLength={50}
              placeholder="interested"
              onChange={(e) => onChange({ tag: e.target.value })}
            />
          </div>
          {then()}
        </>
      );
    case "set_field":
      return (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">Contact field</Label>
              <Input
                value={step.field ?? ""}
                maxLength={40}
                placeholder="school_name"
                onChange={(e) => onChange({ field: e.target.value.replace(/[^a-zA-Z0-9_]/g, "_") })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Value</Label>
              <Input
                value={step.value ?? ""}
                maxLength={500}
                placeholder={variables[0] ? `{{${variables[0].name}}}` : "Value"}
                onChange={(e) => onChange({ value: e.target.value })}
              />
            </div>
          </div>
          {then()}
        </>
      );
    case "split":
      return (
        <>
          <div className="space-y-1">
            <Label className="text-xs">Share of people sent to A (%)</Label>
            <Input
              type="number"
              min={1}
              max={99}
              className="w-28"
              value={step.percentage ?? 50}
              onChange={(e) => onChange({ percentage: Math.round(Number(e.target.value) || 50) })}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {then(`A (${step.percentage ?? 50}%)`)}
            <TargetSelect
              label={`B (${100 - (step.percentage ?? 50)}%)`}
              value={step.altNext}
              index={index}
              steps={steps}
              onChange={(altNext) => onChange({ altNext })}
            />
          </div>
        </>
      );
    case "save_lead":
      return (
        <>
          <p className="text-xs text-muted-foreground">
            Creates the person as a lead (or adds a note to the lead they created before), with
            every answer saved so far in the notes. Their chat name and phone number are used unless
            you pick answers below.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {(
              [
                ["nameVariable", "Name from"],
                ["emailVariable", "Email from"],
                ["companyVariable", "Company / school from"],
              ] as const
            ).map(([field, label]) => (
              <div key={field} className="space-y-1">
                <Label className="text-xs">{label}</Label>
                <Select
                  value={step[field] ?? "__none"}
                  onValueChange={(value) =>
                    onChange({ [field]: value === "__none" ? undefined : value })
                  }
                >
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none">
                      {field === "nameVariable" ? "Chat name" : "Not collected"}
                    </SelectItem>
                    {variables.map((v) => (
                      <SelectItem key={v.name} value={v.name}>
                        {v.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}
          </div>
          {then()}
        </>
      );
    case "handoff":
      return (
        <div className="space-y-1">
          <Label className="text-xs">Note for the person taking over</Label>
          <Input
            value={step.note ?? ""}
            maxLength={500}
            onChange={(e) => onChange({ note: e.target.value })}
          />
          <p className="text-[11px] text-muted-foreground">The automation stops here.</p>
        </div>
      );
    case "end":
      return <p className="text-xs text-muted-foreground">The automation stops here.</p>;
  }
}

function MessageFields({
  step,
  buttonsAllowed,
  onChange,
  question,
}: {
  step: WorkflowStep;
  buttonsAllowed: boolean;
  onChange: (patch: Partial<WorkflowStep>) => void;
  question?: boolean;
}) {
  const quick = step.quickReplies ?? [];
  const buttons = step.buttons ?? [];
  return (
    <>
      <Textarea
        rows={3}
        maxLength={2000}
        value={step.text ?? ""}
        placeholder={
          question ? "What's your budget?" : "Hi {{contact.name}}! Thanks for reaching out."
        }
        onChange={(e) => onChange({ text: e.target.value })}
      />
      {buttonsAllowed ? (
        <div className="space-y-2">
          {buttons.length === 0 ? (
            <div className="space-y-1">
              <Label className="text-xs">Quick-reply options (optional, comma separated)</Label>
              <Input
                value={quick.join(", ")}
                placeholder="Sales, Support, Pricing"
                onChange={(e) =>
                  onChange({
                    quickReplies: e.target.value
                      .split(",")
                      .map((q) => q.trimStart())
                      .slice(0, 13),
                  })
                }
                onBlur={() =>
                  onChange({ quickReplies: quick.map((q) => q.trim()).filter(Boolean) })
                }
              />
            </div>
          ) : null}
          {quick.filter((q) => q.trim()).length === 0 ? (
            <div className="space-y-1">
              {buttons.map((button, i) => (
                <div key={i} className="grid grid-cols-[140px_1fr_auto] gap-2">
                  <Input
                    placeholder="Button label"
                    maxLength={20}
                    value={button.title}
                    onChange={(e) =>
                      onChange({
                        buttons: buttons.map((b, j) =>
                          j === i ? { ...b, title: e.target.value } : b,
                        ),
                      })
                    }
                  />
                  <Input
                    placeholder="https://…"
                    value={button.url}
                    onChange={(e) =>
                      onChange({
                        buttons: buttons.map((b, j) =>
                          j === i ? { ...b, url: e.target.value } : b,
                        ),
                      })
                    }
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Remove button"
                    onClick={() => onChange({ buttons: buttons.filter((_, j) => j !== i) })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              {buttons.length < 3 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => onChange({ buttons: [...buttons, { title: "", url: "" }] })}
                >
                  <Plus className="mr-1 h-3 w-3" /> Link button
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function ConditionFields({
  step,
  index,
  steps,
  variables,
  onChange,
}: {
  step: WorkflowStep;
  index: number;
  steps: WorkflowStep[];
  variables: Array<{ name: string; label: string }>;
  onChange: (patch: Partial<WorkflowStep>) => void;
}) {
  const rules = step.rules ?? [];
  const setRule = (r: number, patch: Partial<StepRule>) =>
    onChange({ rules: rules.map((rule, i) => (i === r ? { ...rule, ...patch } : rule)) });
  return (
    <>
      <p className="text-xs text-muted-foreground">
        Rules are checked in order; the first one that matches decides where to go.
      </p>
      {rules.map((rule, r) => {
        const tagRule = rule.operator === "has_tag" || rule.operator === "not_has_tag";
        const noValue = rule.operator === "exists" || rule.operator === "not_exists";
        return (
          <div key={rule.id} className="space-y-2 rounded-md border p-2">
            <div className="flex items-center justify-between text-xs font-medium">
              <span>Rule {r + 1}</span>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                aria-label="Remove rule"
                onClick={() => onChange({ rules: rules.filter((_, i) => i !== r) })}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              {tagRule ? (
                <div className="flex items-center text-xs text-muted-foreground">The contact</div>
              ) : (
                <Select
                  value={rule.variable}
                  onValueChange={(variable) => setRule(r, { variable })}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Answer" />
                  </SelectTrigger>
                  <SelectContent>
                    {variables.map((v) => (
                      <SelectItem key={v.name} value={v.name}>
                        Answer: {v.name}
                      </SelectItem>
                    ))}
                    {BUILTIN_VARIABLES.map((name) => (
                      <SelectItem key={name} value={name}>
                        {BUILTIN_LABELS[name] ?? name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <Select
                value={rule.operator}
                onValueChange={(operator) =>
                  setRule(r, { operator: operator as ConditionOperator })
                }
              >
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(OPERATOR_LABELS) as ConditionOperator[]).map((op) => (
                    <SelectItem key={op} value={op}>
                      {OPERATOR_LABELS[op]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {noValue ? null : (
                <Input
                  className="h-9"
                  value={rule.value ?? ""}
                  maxLength={200}
                  placeholder={tagRule ? "tag" : "value"}
                  onChange={(e) => setRule(r, { value: e.target.value })}
                />
              )}
            </div>
            <TargetSelect
              label="Go to"
              value={rule.next}
              index={index}
              steps={steps}
              onChange={(next) => setRule(r, { next })}
            />
          </div>
        );
      })}
      {rules.length < MAX_RULES ? (
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-xs"
          onClick={() =>
            onChange({
              rules: [
                ...rules,
                {
                  id: newId("r"),
                  variable: variables.at(-1)?.name ?? "lastMessage",
                  operator: "contains",
                  value: "",
                },
              ],
            })
          }
        >
          <Plus className="mr-1 h-3 w-3" /> Add rule
        </Button>
      ) : null}
      <TargetSelect
        label="Otherwise"
        value={step.altNext}
        index={index}
        steps={steps}
        onChange={(altNext) => onChange({ altNext })}
      />
    </>
  );
}

function TargetSelect({
  label,
  value,
  index,
  steps,
  onChange,
}: {
  label: string;
  value: string | undefined;
  index: number;
  steps: WorkflowStep[];
  onChange: (value: string | undefined) => void;
}) {
  const isLast = index === steps.length - 1;
  const choices = steps
    .map((step, i) => ({ step, i }))
    .filter(({ step, i }) => i > index + 1 || (i <= index && step.type === "ask"));
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Select
        value={value || NEXT}
        onValueChange={(next) => onChange(next === NEXT ? undefined : next)}
      >
        <SelectTrigger className="h-9">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NEXT}>
            {isLast ? "Finish" : `Continue to step ${index + 2}`}
          </SelectItem>
          {!isLast ? <SelectItem value={END_TARGET}>Finish</SelectItem> : null}
          {choices.map(({ step, i }) => (
            <SelectItem key={step.id} value={step.id}>
              {i <= index ? "Back to" : "Jump to"} step {i + 1}: {STEP_INFO[step.type].label}
            </SelectItem>
          ))}
          {value && value !== END_TARGET && !steps.some((s) => s.id === value) ? (
            <SelectItem value={value}>Missing step</SelectItem>
          ) : null}
        </SelectContent>
      </Select>
    </div>
  );
}

function MinutesInput({ value, onChange }: { value: number; onChange: (minutes: number) => void }) {
  const unit = value % 1440 === 0 ? 1440 : value % 60 === 0 ? 60 : 1;
  return (
    <div className="flex gap-2">
      <Input
        type="number"
        min={1}
        className="w-24"
        value={value / unit}
        onChange={(e) => onChange(Math.max(1, Math.round(Number(e.target.value) || 1)) * unit)}
      />
      <Select
        value={String(unit)}
        onValueChange={(next) => onChange(Math.max(1, Math.round(value / unit)) * Number(next))}
      >
        <SelectTrigger className="h-9 w-28">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="1">minutes</SelectItem>
          <SelectItem value="60">hours</SelectItem>
          <SelectItem value="1440">days</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}
