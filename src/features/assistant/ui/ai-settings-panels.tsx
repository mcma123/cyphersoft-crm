import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { AlertTriangle, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { ModelPicker } from "./model-picker";

function NotConfiguredNotice() {
  return (
    <div className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>
        The OpenRouter API key is not set on the server yet, so the assistant can't reply. Ask your
        developer to set <code className="font-mono">OPENROUTER_API_KEY</code> on the Convex deployment.
      </span>
    </div>
  );
}

/** Admin only: the company's default chat model, speech-to-text model, and the user-override switch. */
export function CompanyAiSettingsPanel() {
  const settings = useQuery(api.ai.settings.getSettings, {});
  const update = useMutation(api.ai.settings.updateCompanySettings);
  const [chatModelId, setChatModelId] = useState<string | null>(null);
  const [transcriptionModelId, setTranscriptionModelId] = useState<string>("");
  const [allowOverride, setAllowOverride] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setChatModelId(settings.company.chatModelId);
    setTranscriptionModelId(settings.company.transcriptionModelId);
    setAllowOverride(settings.company.allowUserModelOverride);
  }, [settings]);

  if (!settings) return <Card className="p-6 text-sm text-muted-foreground">Loading AI settings…</Card>;
  if (!settings.canManage) return null;

  const dirty =
    chatModelId !== settings.company.chatModelId ||
    transcriptionModelId !== settings.company.transcriptionModelId ||
    allowOverride !== settings.company.allowUserModelOverride;

  async function save() {
    if (!chatModelId) return;
    setSaving(true);
    try {
      await update({ chatModelId, transcriptionModelId, allowUserModelOverride: allowOverride });
      toast.success("AI settings saved");
    } catch (error) {
      toast.error("Could not save AI settings", {
        description: readableErrorMessage(error, "Please try again."),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="space-y-5 p-6">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Sparkles className="h-4 w-4" />
        </div>
        <div>
          <h2 className="text-base font-semibold">AI assistant</h2>
          <p className="text-sm text-muted-foreground">
            Models are served by OpenRouter. The assistant only ever acts within each user's own
            permissions.
          </p>
        </div>
      </div>

      {!settings.openRouterConfigured && <NotConfiguredNotice />}

      <div className="space-y-2">
        <Label>Chat model (company default)</Label>
        <ModelPicker value={chatModelId} onChange={setChatModelId} />
        <p className="text-xs text-muted-foreground">
          Only models that can use tools are listed, because the assistant needs tools to work in the CRM.
        </p>
      </div>

      <div className="space-y-2">
        <Label>Speech-to-text model (voice input)</Label>
        <Select value={transcriptionModelId} onValueChange={setTranscriptionModelId}>
          <SelectTrigger>
            <SelectValue placeholder="Choose a model" />
          </SelectTrigger>
          <SelectContent>
            {settings.transcriptionModelOptions.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center justify-between gap-4 rounded-md border border-border p-3">
        <div>
          <div className="text-sm font-medium">Let users choose their own model</div>
          <p className="text-xs text-muted-foreground">
            When on, each user can pick a different model in their AI settings. Costs may vary by model.
          </p>
        </div>
        <Switch checked={allowOverride} onCheckedChange={setAllowOverride} aria-label="Let users choose their own model" />
      </div>

      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">
          {settings.company.updatedAt
            ? `Last updated ${new Date(settings.company.updatedAt).toLocaleString()}`
            : "Using the built-in defaults."}
        </p>
        <Button onClick={save} disabled={!dirty || saving || !chatModelId}>
          {saving ? "Saving…" : "Save AI settings"}
        </Button>
      </div>
    </Card>
  );
}

/** Every user: their own chat model, available only when admins allow it. */
export function MyAiModelPanel({ compact = false }: { compact?: boolean }) {
  const settings = useQuery(api.ai.settings.getSettings, {});
  const setMyModel = useMutation(api.ai.settings.setMyChatModel);
  const [saving, setSaving] = useState(false);

  if (!settings) return null;
  const allowed = settings.company.allowUserModelOverride;

  async function choose(modelId: string | null) {
    setSaving(true);
    try {
      await setMyModel({ chatModelId: modelId });
      toast.success(modelId ? "Your AI model was updated" : "Using the company default model");
    } catch (error) {
      toast.error("Could not change your AI model", {
        description: readableErrorMessage(error, "Please try again."),
      });
    } finally {
      setSaving(false);
    }
  }

  const body = (
    <div className="space-y-2">
      {!compact && <h2 className="text-base font-semibold">My AI model</h2>}
      {allowed ? (
        <>
          <ModelPicker
            value={settings.myChatModelId ?? settings.company.chatModelId}
            onChange={(modelId) => void choose(modelId)}
            disabled={saving}
          />
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {settings.myChatModelId
                ? "You're using your own choice."
                : `Using the company default (${settings.company.chatModelId}).`}
            </span>
            {settings.myChatModelId && (
              <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => void choose(null)}>
                Use company default
              </Button>
            )}
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          The assistant uses the company model{" "}
          <span className="font-medium text-foreground">{settings.company.chatModelId}</span>. Your
          administrator can allow users to choose their own.
        </p>
      )}
    </div>
  );

  return compact ? body : <Card className="p-6">{body}</Card>;
}
