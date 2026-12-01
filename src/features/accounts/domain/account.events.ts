import type { DomainActor, DomainEvent } from "@/core/domain/domain-event";
import type { Account } from "@/features/accounts/domain/account";

function createEventId(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createAccountCreatedEvent(
  account: Account,
  actor: DomainActor,
): DomainEvent<{ accountId: string; ownerName: string }> {
  return {
    eventId: createEventId("evt"),
    eventType: "account.created",
    version: 1,
    aggregateId: account.id,
    aggregateType: "account",
    occurredAt: new Date().toISOString(),
    actor,
    data: {
      accountId: account.id,
      ownerName: account.ownerName,
    },
  };
}

export function createAccountsImportedEvent(
  count: number,
  actor: DomainActor,
): DomainEvent<{ importedCount: number }> {
  return {
    eventId: createEventId("evt"),
    eventType: "account.imported",
    version: 1,
    aggregateId: "account-batch",
    aggregateType: "account",
    occurredAt: new Date().toISOString(),
    actor,
    data: {
      importedCount: count,
    },
  };
}
