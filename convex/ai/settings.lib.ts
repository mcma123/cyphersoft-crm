// AI assistant settings rules. Import-free so Node tests can load it directly.

/** Chat model used when an admin has not picked one. Must support tool calling on OpenRouter. */
export const DEFAULT_CHAT_MODEL_ID = "anthropic/claude-sonnet-5.5";
/** Speech-to-text model (OpenRouter /audio/transcriptions) used when an admin has not picked one. */
export const DEFAULT_TRANSCRIPTION_MODEL_ID = "openai/whisper-large-v3-turbo";

/** Speech-to-text models offered in Settings. All are OpenAI Whisper models served by OpenRouter. */
export const TRANSCRIPTION_MODEL_OPTIONS = [
  { id: "openai/whisper-large-v3-turbo", label: "Whisper Large v3 Turbo (fast, lowest cost)" },
  { id: "openai/whisper-large-v3", label: "Whisper Large v3" },
  { id: "openai/whisper-1", label: "Whisper 1" },
] as const;

const MODEL_ID_PATTERN = /^~?[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/i;

/** OpenRouter model ids look like `vendor/model` or `vendor/model:variant` (a leading `~` marks an alias). */
export function isValidModelId(value: string) {
  return value.length <= 120 && MODEL_ID_PATTERN.test(value);
}

export function isAllowedTranscriptionModel(value: string) {
  return TRANSCRIPTION_MODEL_OPTIONS.some((option) => option.id === value);
}

export type AiCompanySettings = {
  chatModelId?: string | null;
  transcriptionModelId?: string | null;
  allowUserModelOverride?: boolean | null;
};

/** The chat model for one request: the user's own pick (only when admins allow it), else the company default. */
export function resolveChatModelId(
  company: AiCompanySettings | null | undefined,
  userModelId: string | null | undefined,
) {
  const companyModel =
    company?.chatModelId && isValidModelId(company.chatModelId)
      ? company.chatModelId
      : DEFAULT_CHAT_MODEL_ID;
  if (company?.allowUserModelOverride && userModelId && isValidModelId(userModelId)) {
    return userModelId;
  }
  return companyModel;
}

export function resolveTranscriptionModelId(company: AiCompanySettings | null | undefined) {
  const model = company?.transcriptionModelId;
  return model && isAllowedTranscriptionModel(model) ? model : DEFAULT_TRANSCRIPTION_MODEL_ID;
}

export type OpenRouterModel = {
  id: string;
  name: string;
  contextLength: number;
  /** US dollars per one million input tokens; null when unknown. */
  inputPricePerMillion: number | null;
  /** US dollars per one million output tokens; null when unknown. */
  outputPricePerMillion: number | null;
};

type RawOpenRouterModel = {
  id?: unknown;
  name?: unknown;
  context_length?: unknown;
  supported_parameters?: unknown;
  pricing?: { prompt?: unknown; completion?: unknown } | null;
  architecture?: { output_modalities?: unknown } | null;
};

function perMillion(value: unknown) {
  const price = typeof value === "string" ? Number(value) : typeof value === "number" ? value : NaN;
  return Number.isFinite(price) && price >= 0 ? Math.round(price * 1_000_000 * 1000) / 1000 : null;
}

/**
 * Keep only chat models that can call tools (the assistant needs tools to work in the CRM),
 * dropping batch-only variants, and reduce each to the fields the picker shows.
 */
export function toolCapableModels(raw: unknown): OpenRouterModel[] {
  const list = Array.isArray((raw as { data?: unknown })?.data)
    ? ((raw as { data: unknown[] }).data as RawOpenRouterModel[])
    : [];
  const models: OpenRouterModel[] = [];
  for (const item of list) {
    if (typeof item?.id !== "string" || !isValidModelId(item.id)) continue;
    if (item.id.endsWith(":batch")) continue;
    const params = Array.isArray(item.supported_parameters) ? item.supported_parameters : [];
    if (!params.includes("tools")) continue;
    const outputs = item.architecture?.output_modalities;
    if (Array.isArray(outputs) && !outputs.includes("text")) continue;
    models.push({
      id: item.id,
      name: typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 120) : item.id,
      contextLength: typeof item.context_length === "number" ? item.context_length : 0,
      inputPricePerMillion: perMillion(item.pricing?.prompt),
      outputPricePerMillion: perMillion(item.pricing?.completion),
    });
  }
  models.sort((a, b) => a.name.localeCompare(b.name));
  return models;
}

const ROLE_LABELS: Record<string, string> = {
  sales_only: "Salesperson",
  sales_plus_development: "Salesperson (with development)",
  product_stock_manager: "Product and stock manager",
  sales_manager: "Sales manager",
  admin: "Administrator",
};

export function roleLabel(profileKey: string) {
  return ROLE_LABELS[profileKey] ?? profileKey;
}

/** IANA time zone check without Intl lookups that differ between runtimes. */
export function sanitizeTimeZone(value: string | null | undefined, fallback: string) {
  if (!value || value.length > 64 || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(value)) {
    return fallback;
  }
  return value;
}
