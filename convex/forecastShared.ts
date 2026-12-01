import { ConvexError, v } from "convex/values";
import { isValidForecastRecipientEmail } from "./forecastEmailSuppression";

// Probability ladder (see forecastRules.lib.ts): 0 uncontacted, 10 contacted, 20 demo given,
// 40 quote awaiting approval, 50 quote approved, 80 customer approved (manual), 100 closed won.
export const forecastProbabilities = [0, 10, 20, 40, 50, 80, 100] as const;
export type ForecastProbability = (typeof forecastProbabilities)[number];

export const forecastProbabilityValidator = v.union(
  v.literal(0),
  v.literal(10),
  v.literal(20),
  v.literal(40),
  v.literal(50),
  v.literal(80),
  v.literal(100),
);

export const approvedTemplateVariables = [
  "contact_first_name",
  "contact_name",
  "company_name",
  "salesperson_name",
  "product_name",
] as const;

export type TemplateVariables = Record<(typeof approvedTemplateVariables)[number], string>;

const variablePattern = /{{\s*([^{}]+?)\s*}}/g;

export function assertForecastProbability(value: number): ForecastProbability {
  if (!forecastProbabilities.includes(value as ForecastProbability)) {
    throw new ConvexError("Forecast probability must be 0%, 10%, 20%, 40%, 50%, 80%, or 100%.");
  }
  return value as ForecastProbability;
}

export function stageForProbability(probability: ForecastProbability) {
  if (probability === 100) return "Closed Won" as const;
  if (probability === 80) return "Approved" as const;
  if (probability === 50) return "Quote Sent" as const;
  if (probability === 40) return "Quote Pending Approval" as const;
  if (probability === 20) return "Demo Given" as const;
  if (probability === 10) return "Contacted" as const;
  return "Uncontacted" as const;
}

export function migrationProbability(stage: string, status: string): ForecastProbability {
  if (status === "Closed Won" || stage === "Closed Won") return 100;
  if (status === "Closed Lost") return 0;
  if (stage === "Approved") return 80;
  if (stage === "Quote Sent" || stage === "Proposal" || stage === "Negotiation" || stage === "Closing") {
    return 50;
  }
  if (stage === "Quote Pending Approval") return 40;
  if (stage === "Demo Given") return 20;
  if (stage === "Uncontacted") return 0;
  return 10;
}

export function canonicalDealStage(stage: string, status: string) {
  return stageForProbability(migrationProbability(stage, status));
}

export function normalizeTemplateText(value: string, label: string, maxLength: number) {
  const normalized = value.trim();
  if (!normalized) throw new ConvexError(`${label} is required.`);
  if (normalized.length > maxLength) {
    throw new ConvexError(`${label} must be ${maxLength.toLocaleString()} characters or fewer.`);
  }
  return normalized;
}

export function validateTemplateVariables(subject: string, body: string) {
  const unknown = new Set<string>();
  for (const value of [subject, body]) {
    for (const match of value.matchAll(variablePattern)) {
      const variable = match[1];
      if (
        !approvedTemplateVariables.includes(variable as (typeof approvedTemplateVariables)[number])
      ) {
        unknown.add(variable);
      }
    }
    if (
      value.replace(variablePattern, "").includes("{{") ||
      value.replace(variablePattern, "").includes("}}")
    ) {
      throw new ConvexError("Template contains an incomplete variable placeholder.");
    }
  }
  if (unknown.size) {
    throw new ConvexError(`Unknown template variable(s): ${Array.from(unknown).join(", ")}.`);
  }
}

export function renderTemplate(value: string, variables: TemplateVariables) {
  return value.replace(variablePattern, (_match, variable: string) => {
    const replacement = variables[variable as keyof TemplateVariables];
    if (!replacement?.trim()) {
      throw new ConvexError(`Template variable {{${variable}}} could not be resolved.`);
    }
    return replacement;
  });
}

export function isValidEmail(value: string) {
  return isValidForecastRecipientEmail(value);
}

export function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function plainTextToHtml(value: string) {
  return value
    .split(/\n{2,}/)
    .map(
      (paragraph) =>
        `<p style="margin:0 0 16px">${escapeHtml(paragraph).replaceAll("\n", "<br>")}</p>`,
    )
    .join("");
}
