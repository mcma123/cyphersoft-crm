import { useEffect, useMemo, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { ListTree, LoaderCircle, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  AUTOMATION_TEMPLATE_INFO,
  MAX_QUESTIONS,
  TEMPLATE_PLATFORMS,
  canDmCommenters,
  templateToSteps,
  validateAutomation,
  type AutomationConfig,
  type AutomationTemplate,
} from "../../../../convex/automations.lib";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import type { AutomationRow } from "./automations-page";
import { StepsEditor } from "./steps-editor";

type Account = { zernioAccountId: string; platform: string; label: string };

const PLATFORM_NAMES: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  threads: "Threads",
  linkedin: "LinkedIn",
  youtube: "YouTube",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
};

function keywordsToText(list?: string[]) {
  return (list ?? []).join(", ");
}
function textToKeywords(value: string) {
  return value
    .split(/[,\n]/)
    .map((k) => k.trim())
    .filter(Boolean);
}

export function AutomationBuilder({
  open,
  template: initialTemplate,
  editing,
  onClose,
}: {
  open: boolean;
  template: AutomationTemplate;
  editing: AutomationRow | null;
  onClose: () => void;
}) {
  const listAccounts = useAction(api.automationActions.listAutomationAccounts);
  const save = useAction(api.automationActions.saveAutomation);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [name, setName] = useState("");
  const [accountId, setAccountId] = useState("");
  const [config, setConfig] = useState<AutomationConfig>({});
  const [keywordText, setKeywordText] = useState("");
  const [busy, setBusy] = useState(false);
  const [template, setTemplate] = useState<AutomationTemplate>(initialTemplate);

  useEffect(() => {
    if (!open) return;
    const template = initialTemplate;
    setTemplate(template);
    setAccounts(null);
    listAccounts({})
      .then(setAccounts)
      .catch((error) => {
        setAccounts([]);
        toast.error(readableErrorMessage(error, "Couldn't load the accounts."));
      });
    setName(editing?.name ?? "");
    setAccountId(editing?.zernioAccountId ?? "");
    const initial: AutomationConfig = editing?.config ?? defaultConfig(template);
    setConfig(initial);
    setKeywordText(
      keywordsToText(template === "comment_reply" ? initial.keywords : initial.triggerKeywords),
    );
  }, [open, editing, initialTemplate, listAccounts]);

  const options = useMemo(
    () =>
      (accounts ?? []).filter((account) => TEMPLATE_PLATFORMS[template].includes(account.platform)),
    [accounts, template],
  );
  const account =
    options.find((a) => a.zernioAccountId === accountId) ??
    (editing && editing.zernioAccountId === accountId
      ? { zernioAccountId: accountId, platform: editing.platform, label: editing.accountLabel }
      : undefined);
  const platform = account?.platform ?? "";
  const fullConfig: AutomationConfig = {
    ...config,
    ...(template === "comment_reply"
      ? { keywords: textToKeywords(keywordText) }
      : { triggerKeywords: textToKeywords(keywordText) }),
  };
  const problems = account
    ? validateAutomation({ name, template, platform, config: fullConfig })
    : ["Choose an account."];
  const set = (patch: Partial<AutomationConfig>) =>
    setConfig((current) => ({ ...current, ...patch }));
  const posts = useQuery(
    api.automations.listPostsForAccount,
    template === "comment_reply" && accountId ? { zernioAccountId: accountId } : "skip",
  );

  async function submit() {
    if (!account) return;
    setBusy(true);
    try {
      await save({
        automationId: editing?._id as Id<"crm_automations"> | undefined,
        name,
        template,
        platform: account.platform,
        zernioAccountId: account.zernioAccountId,
        accountLabel: `${PLATFORM_NAMES[account.platform] ?? account.platform} · ${account.label}`,
        config: fullConfig,
      });
      toast.success(
        editing?.status === "active" && editing.canPause
          ? "Saved."
          : "Saved as a draft. Send it for approval, or switch it on if you're an admin or sales manager.",
      );
      onClose();
    } catch (error) {
      toast.error(readableErrorMessage(error, "Couldn't save the automation."));
    } finally {
      setBusy(false);
    }
  }

  function openInStepsEditor() {
    setConfig({ ...fullConfig, steps: templateToSteps(template, fullConfig) });
    setTemplate("custom_workflow");
  }

  const info = AUTOMATION_TEMPLATE_INFO[template];
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        className={`w-full overflow-y-auto ${template === "custom_workflow" ? "sm:max-w-[820px]" : "sm:max-w-[620px]"}`}
      >
        <SheetHeader className="text-left">
          <SheetTitle>{editing ? `Edit: ${editing.name}` : info.title}</SheetTitle>
          <SheetDescription>{info.description}</SheetDescription>
        </SheetHeader>
        <div className="mt-6 space-y-5">
          <div className="space-y-2">
            <Label htmlFor="automation-name">Name</Label>
            <Input
              id="automation-name"
              value={name}
              maxLength={120}
              placeholder="e.g. Price enquiries on Instagram"
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>Account</Label>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger>
                <SelectValue
                  placeholder={accounts === null ? "Loading accounts…" : "Choose an account"}
                />
              </SelectTrigger>
              <SelectContent>
                {options.map((option) => (
                  <SelectItem key={option.zernioAccountId} value={option.zernioAccountId}>
                    {PLATFORM_NAMES[option.platform] ?? option.platform} · {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {accounts !== null && options.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No connected{" "}
                {TEMPLATE_PLATFORMS[template].map((p) => PLATFORM_NAMES[p] ?? p).join(", ")}{" "}
                account. An admin connects accounts in Social Media &gt; Accounts (WhatsApp in
                WhatsApp &gt; Settings).
              </p>
            ) : null}
          </div>

          {template === "comment_reply" ? (
            <>
              <div className="space-y-2">
                <Label>Which posts</Label>
                <Select
                  value={config.zernioPostId ?? "all"}
                  onValueChange={(value) =>
                    set(
                      value === "all"
                        ? { zernioPostId: undefined, postLabel: undefined }
                        : {
                            zernioPostId: value,
                            postLabel: posts?.find((p) => p.zernioPostId === value)?.label,
                          },
                    )
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All posts on this account</SelectItem>
                    {(posts ?? []).map((post) => (
                      <SelectItem key={post.zernioPostId} value={post.zernioPostId}>
                        {post.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <KeywordField
                value={keywordText}
                onChange={setKeywordText}
                hint="Leave empty to answer every comment."
              />
              {keywordText.trim() ? (
                <Select
                  value={config.matchMode ?? "contains"}
                  onValueChange={(value) =>
                    set({ matchMode: value as AutomationConfig["matchMode"] })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="contains">Comment contains a keyword</SelectItem>
                    <SelectItem value="word">Keyword appears as a whole word</SelectItem>
                    <SelectItem value="exact">Comment is exactly a keyword</SelectItem>
                  </SelectContent>
                </Select>
              ) : null}
              {platform && canDmCommenters(platform) ? (
                <div className="space-y-2">
                  <Label>Private message to the commenter</Label>
                  <Textarea
                    rows={3}
                    maxLength={1000}
                    value={config.dmMessage ?? ""}
                    placeholder="Hi! Here are our prices…"
                    onChange={(e) => set({ dmMessage: e.target.value })}
                  />
                  <div className="grid gap-2 sm:grid-cols-[160px_1fr]">
                    <Input
                      placeholder="Button label (optional)"
                      maxLength={20}
                      value={config.buttonTitle ?? ""}
                      onChange={(e) => set({ buttonTitle: e.target.value })}
                    />
                    <Input
                      placeholder="https://… link for the button"
                      value={config.buttonUrl ?? ""}
                      onChange={(e) => set({ buttonUrl: e.target.value })}
                    />
                  </div>
                </div>
              ) : platform ? (
                <p className="text-xs text-muted-foreground">
                  {PLATFORM_NAMES[platform]} only allows public replies to comments.
                </p>
              ) : null}
              <div className="space-y-2">
                <Label>
                  Public reply under the comment{" "}
                  {platform && canDmCommenters(platform) ? "(optional)" : ""}
                </Label>
                <Textarea
                  rows={2}
                  maxLength={2200}
                  value={config.commentReply ?? ""}
                  placeholder="Thanks! We've sent you a message."
                  onChange={(e) => set({ commentReply: e.target.value })}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Each person gets an answer once per post.
              </p>
            </>
          ) : (
            <>
              <div className="space-y-2">
                <Label>Start when a message arrives</Label>
                <Select
                  value={config.triggerMatch ?? "any"}
                  onValueChange={(value) =>
                    set({ triggerMatch: value as AutomationConfig["triggerMatch"] })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">Any message</SelectItem>
                    <SelectItem value="contains">Message contains a keyword</SelectItem>
                    <SelectItem value="exact">Message is exactly a keyword</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {config.triggerMatch && config.triggerMatch !== "any" ? (
                <KeywordField value={keywordText} onChange={setKeywordText} />
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex items-center gap-2 text-sm">
                  <Switch
                    checked={Boolean(config.onlyFirstMessage)}
                    onCheckedChange={(checked) => set({ onlyFirstMessage: checked })}
                  />
                  Only a person's first message
                </label>
                <div className="flex items-center gap-2 text-sm">
                  <span className="shrink-0">Not again for</span>
                  <Input
                    type="number"
                    min={1}
                    max={720}
                    className="w-20"
                    value={config.cooldownHours ?? 24}
                    onChange={(e) =>
                      set({ cooldownHours: Math.round(Number(e.target.value) || 24) })
                    }
                  />
                  <span>hours</span>
                </div>
              </div>
            </>
          )}

          {template === "dm_auto_reply" ? (
            <>
              <div className="space-y-2">
                <Label>Automatic reply</Label>
                <Textarea
                  rows={4}
                  maxLength={2000}
                  value={config.replyText ?? ""}
                  placeholder="Hi {{contact.name}}! Thanks for your message, we'll reply within the hour."
                  onChange={(e) => set({ replyText: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                  You can use {"{{contact.name}}"} for the person's name.
                </p>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={Boolean(config.handoff)}
                  onCheckedChange={(checked) => set({ handoff: checked })}
                />
                Flag the chat for a person to follow up
              </label>
            </>
          ) : null}

          {template === "dm_auto_reply" || template === "lead_capture" ? (
            <Button variant="outline" size="sm" onClick={openInStepsEditor}>
              <ListTree className="mr-1.5 h-4 w-4" /> Customise in the steps editor
            </Button>
          ) : null}

          {template === "custom_workflow" ? (
            <div className="space-y-2">
              <Label>Steps</Label>
              <StepsEditor
                steps={config.steps ?? []}
                platform={platform}
                onChange={(steps) => set({ steps })}
              />
            </div>
          ) : null}

          {template === "lead_capture" ? (
            <>
              <div className="space-y-2">
                <Label>Questions (asked one at a time)</Label>
                {(config.questions ?? []).map((question, index) => (
                  <div key={index} className="flex gap-2">
                    <Input
                      value={question.question}
                      placeholder={`Question ${index + 1}`}
                      onChange={(e) =>
                        set({
                          questions: (config.questions ?? []).map((q, i) =>
                            i === index ? { question: e.target.value } : q,
                          ),
                        })
                      }
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Remove question"
                      onClick={() =>
                        set({ questions: (config.questions ?? []).filter((_, i) => i !== index) })
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={(config.questions ?? []).length >= MAX_QUESTIONS}
                  onClick={() =>
                    set({ questions: [...(config.questions ?? []), { question: "" }] })
                  }
                >
                  <Plus className="mr-1 h-4 w-4" /> Add question
                </Button>
              </div>
              <div className="space-y-2">
                <Label>Thank-you message</Label>
                <Textarea
                  rows={2}
                  value={config.thankYou ?? ""}
                  onChange={(e) => set({ thankYou: e.target.value })}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                When someone answers the questions, they're added as a new lead owned by{" "}
                {editing?.ownerName ?? "you"}, with their answers in the notes. If they don't reply
                for 24 hours, the chat ends.
              </p>
            </>
          ) : null}

          {problems.length && (name || accountId) ? (
            <Alert variant="destructive">
              <AlertDescription>
                <ul className="list-disc space-y-1 pl-4 text-xs">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={busy || problems.length > 0} onClick={() => void submit()}>
              {busy ? <LoaderCircle className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Save
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function KeywordField({
  value,
  onChange,
  hint,
}: {
  value: string;
  onChange: (value: string) => void;
  hint?: string;
}) {
  return (
    <div className="space-y-1">
      <Label>Keywords</Label>
      <Input
        value={value}
        placeholder="price, quote, info"
        onChange={(e) => onChange(e.target.value)}
      />
      <p className="text-xs text-muted-foreground">Separate with commas. {hint}</p>
    </div>
  );
}

function defaultConfig(template: AutomationTemplate): AutomationConfig {
  if (template === "comment_reply") return { matchMode: "contains" };
  if (template === "dm_auto_reply")
    return { triggerMatch: "any", onlyFirstMessage: true, cooldownHours: 24 };
  if (template === "custom_workflow") {
    return {
      triggerMatch: "any",
      onlyFirstMessage: true,
      cooldownHours: 24,
      steps: [
        { id: "s1", type: "message", text: "Hi {{contact.name}}! Thanks for getting in touch." },
        {
          id: "s2",
          type: "ask",
          text: "How can we help you today?",
          saveAs: "need",
          timeoutMinutes: 1440,
          altNext: "__end",
        },
        { id: "s3", type: "save_lead" },
        { id: "s4", type: "handoff", note: "New chat lead. Please follow up." },
      ],
    };
  }
  return {
    triggerMatch: "any",
    onlyFirstMessage: true,
    cooldownHours: 24,
    questions: [
      { question: "Hi! What's your name?" },
      { question: "Which school or company are you from?" },
      { question: "How can we help you?" },
    ],
    thankYou: "Thank you! Someone from our team will contact you shortly.",
  };
}
