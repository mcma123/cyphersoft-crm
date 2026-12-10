export const adminAuditEventTypes = [
  "auth.signin",
  "auth.signout",
  "auth.signin_failed",
  "activity.logged",
  "activity.updated",
  "contact.created",
  "contact.updated",
  "contact.deleted",
  "contact.merged",
  "task.created",
  "task.updated",
  "task.note_added",
  "task.completed",
  "task.deleted",
  "task.email_sent",
  "demo.scheduled",
  "demo.updated",
  "demo.rescheduled",
  "demo.cancelled",
  "demo.completed",
  "demo.deleted",
  "calendar.event_created",
  "lead_intelligence.connected",
  "lead_intelligence.configured",
  "lead_intelligence.refreshed",
  "lead_intelligence.disconnected",
  "lead.qualified",
  "lead.converted",
  "lead.merged",
  "lead.email_sent",
  "lead.updated",
  "deal.email_sent",
  "deal.updated",
  "deal.deleted",
  "organization.created",
  "organization.updated",
  "organization.reassigned",
  "organization.archived",
  "organization.deleted",
  "organization.decision_process_updated",
  "user.created",
  "user.profile_changed",
  "user.password_reset",
  "user.disabled",
  "user.deleted",
  "user.owner_records_consolidated",
  "settings.workspace_updated",
  "settings.ai_updated",
  "assistant.action",
  "chat.channel_created",
  "chat.channel_archived",
  "chat.members_added",
  "chat.message_removed",
  "settings.security_updated",
  "settings.quote_payment_updated",
  "settings.quote_sender_updated",
  "settings.email_sender_updated",
  "settings.price_list_updated",
  "settings.dropdown_options_updated",
  // Legacy: Tag option changes recorded before dropdown fields were generalized.
  "settings.record_tags_updated",
  "quote.archived",
  "quote.restored",
  "quote.deleted",
  "quote.email_sent",
  "quote.review_submitted",
  "quote.review_approved",
  "quote.review_returned",
  "quote.review_invalidated",
  "quote.converted_to_invoice",
  "invoice.email_sent",
  "invoice.paid",
  "delivery_note.generated",
  "invoice.payment_recorded",
  "invoice.shipping_updated",
  "invoice.reverted",
  "invoice.reverted_to_quote",
  "invoice.deleted",
  "invoice.statement_issued",
  "delivery_note.updated",
  "forecast.imported",
  "forecast.deleted",
  "forecast.probability_changed",
  "forecast.note_added",
  "forecast.template_changed",
  "forecast.campaign_queued",
  "forecast.campaign_sent",
  "lead.archived",
  "lead.restored",
  "deal.archived",
  "deal.restored",
  "contact.archived",
  "contact.restored",
  "organization.restored",
  "task.archived",
  "task.restored",
  "product.deleted",
] as const;

export type AdminAuditEventType = (typeof adminAuditEventTypes)[number];
export type AdminAuditAggregateType =
  | "auth"
  | "activity"
  | "contact"
  | "task"
  | "demo"
  | "calendar"
  | "lead_intelligence"
  | "lead"
  | "deal"
  | "organization"
  | "user"
  | "settings"
  | "quote"
  | "invoice"
  | "delivery_note"
  | "forecast"
  | "product"
  | "lead_hunter"
  | "conversation"
  | "social"
  | "automation"
  | "chat";

export type AdminAuditEvent = {
  id: string;
  occurredAt: string;
  actorUserId: string | null;
  actorDisplayName: string;
  eventType: AdminAuditEventType;
  aggregateType: AdminAuditAggregateType;
  aggregateId: string;
  detail: string;
  data: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
};
