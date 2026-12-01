import type { Doc } from "./_generated/dataModel";

export type ForecastEmailSuppressionReason = "bounced" | "complained" | "unsubscribed";

export const forecastEmailSuppressionPriority: Record<ForecastEmailSuppressionReason, number> = {
  bounced: 1,
  complained: 2,
  unsubscribed: 3,
};

export function normalizeForecastRecipientEmail(value: string) {
  return value.trim().toLowerCase();
}

export function isValidForecastRecipientEmail(value: string) {
  const normalized = normalizeForecastRecipientEmail(value);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) && normalized.length <= 254;
}

export function suppressionReasonLabel(reason: ForecastEmailSuppressionReason) {
  if (reason === "unsubscribed") return "Recipient unsubscribed from Forecast emails.";
  if (reason === "complained") return "Recipient reported a previous email as spam.";
  return "Previous delivery to this address bounced.";
}

export function strongestHistoricalForecastEmailSuppression(
  activities: Array<
    Pick<Doc<"crm_forecast_email_activities">, "_id" | "status" | "updatedAt" | "providerEmailId">
  >,
) {
  let strongest:
    | {
        reason: "bounced" | "complained";
        updatedAt: string;
        sourceActivityId: Doc<"crm_forecast_email_activities">["_id"];
        providerEmailId?: string;
      }
    | undefined;
  for (const activity of activities) {
    if (activity.status !== "bounced" && activity.status !== "complained") continue;
    if (
      !strongest ||
      forecastEmailSuppressionPriority[activity.status] >
        forecastEmailSuppressionPriority[strongest.reason] ||
      (activity.status === strongest.reason && activity.updatedAt > strongest.updatedAt)
    ) {
      strongest = {
        reason: activity.status,
        updatedAt: activity.updatedAt,
        sourceActivityId: activity._id,
        providerEmailId: activity.providerEmailId,
      };
    }
  }
  return strongest;
}

export type ForecastEmailAudienceStatus = "eligible" | "unsubscribed";

type AudienceOpportunity = {
  contactEmail: string;
  contactName: string;
  account: string;
};

type AudienceSuppression = {
  reason: ForecastEmailSuppressionReason;
  updatedAt: string;
};

export type ForecastEmailAudienceRow = {
  email: string;
  contactName: string;
  accounts: string[];
  status: ForecastEmailAudienceStatus;
  statusDate: string | null;
};

export function buildForecastEmailAudience(
  opportunities: AudienceOpportunity[],
  suppressionByEmail: Map<string, AudienceSuppression>,
) {
  const recipients = new Map<
    string,
    { contactName: string; accounts: Set<string>; suppression?: AudienceSuppression }
  >();

  for (const opportunity of opportunities) {
    if (!isValidForecastRecipientEmail(opportunity.contactEmail)) continue;
    const email = normalizeForecastRecipientEmail(opportunity.contactEmail);
    const existing = recipients.get(email);
    if (existing) {
      if (!existing.contactName && opportunity.contactName.trim()) {
        existing.contactName = opportunity.contactName.trim();
      }
      if (opportunity.account.trim()) existing.accounts.add(opportunity.account.trim());
      continue;
    }
    recipients.set(email, {
      contactName: opportunity.contactName.trim(),
      accounts: new Set(opportunity.account.trim() ? [opportunity.account.trim()] : []),
      suppression: suppressionByEmail.get(email),
    });
  }

  const eligible: ForecastEmailAudienceRow[] = [];
  const unsubscribed: ForecastEmailAudienceRow[] = [];
  for (const [email, recipient] of recipients) {
    if (recipient.suppression && recipient.suppression.reason !== "unsubscribed") continue;
    const status: ForecastEmailAudienceStatus = recipient.suppression ? "unsubscribed" : "eligible";
    const row: ForecastEmailAudienceRow = {
      email,
      contactName: recipient.contactName || "Unnamed contact",
      accounts: Array.from(recipient.accounts).sort((left, right) => left.localeCompare(right)),
      status,
      statusDate: recipient.suppression?.updatedAt ?? null,
    };
    (status === "eligible" ? eligible : unsubscribed).push(row);
  }

  const byEmail = (left: ForecastEmailAudienceRow, right: ForecastEmailAudienceRow) =>
    left.email.localeCompare(right.email);
  eligible.sort(byEmail);
  unsubscribed.sort(byEmail);
  return {
    eligibleCount: eligible.length,
    unsubscribedCount: unsubscribed.length,
    eligible,
    unsubscribed,
  };
}

export function buildForecastEmailSuppressionMap(
  suppressions: Doc<"crm_forecast_email_suppressions">[],
  activities: Doc<"crm_forecast_email_activities">[],
) {
  const byEmail = new Map<
    string,
    { reason: ForecastEmailSuppressionReason; updatedAt: string; source: "record" | "history" }
  >();
  for (const suppression of suppressions) {
    byEmail.set(normalizeForecastRecipientEmail(suppression.recipientEmail), {
      reason: suppression.reason,
      updatedAt: suppression.updatedAt,
      source: "record",
    });
  }
  for (const activity of activities) {
    if (activity.status !== "bounced" && activity.status !== "complained") continue;
    const recipientEmail = normalizeForecastRecipientEmail(activity.recipientEmail);
    const existing = byEmail.get(recipientEmail);
    const candidate = {
      reason: activity.status,
      updatedAt: activity.updatedAt,
      source: "history" as const,
    };
    if (
      !existing ||
      forecastEmailSuppressionPriority[candidate.reason] >
        forecastEmailSuppressionPriority[existing.reason] ||
      (candidate.reason === existing.reason && candidate.updatedAt > existing.updatedAt)
    ) {
      byEmail.set(recipientEmail, candidate);
    }
  }
  return byEmail;
}
