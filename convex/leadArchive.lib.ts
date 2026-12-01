import { ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { canViewLeads, isLeadOwnedByActor } from "./leadAccess.lib";
import { canAssignLeads } from "./leadOwnership.lib";
import { archivePatch, canActorArchiveRecord, isRecordArchived, ownershipRefusalMessage } from "./recordArchive.lib";

export function canArchiveLeads(profileKey: string) {
  return canViewLeads(profileKey) && canAssignLeads(profileKey);
}

export function requireLeadArchiver(actor: Doc<"users">) {
  if (actor.status !== "active" || !canArchiveLeads(actor.profileKey)) {
    throw new ConvexError("You do not have permission to archive leads.");
  }
}

// Archives or restores leads. `strict` rejects the whole batch when any lead is not the actor's;
// otherwise unauthorized leads are skipped and counted as forbidden (cross-module "archive linked leads").
export async function setLeadRecordsArchived(
  ctx: MutationCtx,
  actor: Doc<"users">,
  leadIds: Id<"crm_leads">[],
  archived: boolean,
  options: { strict: boolean; source: string },
) {
  requireLeadArchiver(actor);
  const accessActor = {
    id: actor._id,
    fullName: actor.fullName,
    username: actor.username,
    profileKey: actor.profileKey,
  };
  const leads = (await Promise.all(leadIds.map((leadId) => ctx.db.get(leadId)))).filter(
    (lead): lead is Doc<"crm_leads"> => lead !== null,
  );
  const allowed = leads.filter((lead) =>
    canActorArchiveRecord(actor.profileKey, isLeadOwnedByActor(accessActor, lead)),
  );
  if (options.strict && allowed.length !== leads.length) {
    const allowedIds = new Set(allowed.map((lead) => lead._id));
    throw new ConvexError(
      ownershipRefusalMessage({
        noun: { singular: "lead", plural: "leads" },
        archived,
        selectedCount: leads.length,
        blocked: leads
          .filter((lead) => !allowedIds.has(lead._id))
          .map((lead) => ({ label: lead.company || lead.name, owner: lead.ownerName || lead.leadOwner })),
      }),
    );
  }

  const now = new Date().toISOString();
  let affected = 0;
  let unchanged = 0;
  for (const lead of allowed) {
    if (isRecordArchived(lead) === archived) {
      unchanged += 1;
      continue;
    }
    await ctx.db.patch(lead._id, archivePatch(archived, actor._id, now));
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: archived ? "lead.archived" : "lead.restored",
      aggregateType: "lead",
      aggregateId: lead._id,
      detail: `${archived ? "Archived" : "Restored"} lead ${lead.name || lead.company}.`,
      metadata: { source: options.source },
    });
    affected += 1;
  }
  return { affected, unchanged, forbidden: leads.length - allowed.length };
}
