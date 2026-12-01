import type { DomainActor } from "@/core/domain/domain-event";
import type { MessageBus } from "@/core/ports/message-bus";
import { parseCurrency } from "@/core/utils/money";
import { createAccountsImportedEvent } from "@/features/accounts/domain/account.events";
import type { Account } from "@/features/accounts/domain/account";
import type { AccountRepository } from "@/features/accounts/ports/account-repository";

function asText(value: unknown) {
  const text = String(value ?? "").trim();
  return text.length > 0 ? text : null;
}

function asNumber(value: unknown) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }

  const parsed = Number.parseFloat(String(value ?? "").trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

function createImportedAccount(row: Record<string, unknown>, index: number): Account | null {
  const name = asText(row.name);
  if (!name) {
    return null;
  }

  return {
    id: `acc_import_${index}_${Math.random().toString(36).slice(2, 8)}`,
    name,
    contactName: asText(row.contact),
    dealsCount: asNumber(row.dealsCount),
    openDeals: asNumber(row.openDeals),
    touchpoints: asNumber(row.touchpoints),
    lastContactAt: asText(row.lastContact),
    totalValueZar: parseCurrency(
      typeof row.totalValue === "string" || typeof row.totalValue === "number"
        ? row.totalValue
        : typeof row.revenue === "string" || typeof row.revenue === "number"
          ? row.revenue
          : undefined,
    ),
    ownerName: asText(row.owner) ?? "Unassigned",
    industry: asText(row.industry),
    city: asText(row.city),
    website: asText(row.website),
    employeeBand: asText(row.employees),
    notes: asText(row.notes),
  };
}

export function importAccounts(
  rows: Record<string, unknown>[],
  dependencies: {
    accountRepository: AccountRepository;
    messageBus: MessageBus;
    actor: DomainActor;
  },
) {
  const imported = rows
    .map((row, index) => createImportedAccount(row, index))
    .filter((account): account is Account => account !== null);

  dependencies.accountRepository.saveMany(imported);
  dependencies.messageBus.publish(
    createAccountsImportedEvent(imported.length, dependencies.actor),
  );

  return imported.length;
}
