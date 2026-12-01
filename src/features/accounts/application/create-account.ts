import type { DomainActor } from "@/core/domain/domain-event";
import type { MessageBus } from "@/core/ports/message-bus";
import { createAccountCreatedEvent } from "@/features/accounts/domain/account.events";
import type { CreateAccountCommand } from "@/features/accounts/domain/account";
import type { AccountRepository } from "@/features/accounts/ports/account-repository";

function createAccountId() {
  return `acc_${Math.random().toString(36).slice(2, 10)}`;
}

export function createAccount(
  command: CreateAccountCommand,
  dependencies: {
    accountRepository: AccountRepository;
    messageBus: MessageBus;
    actor: DomainActor;
  },
) {
  const name = command.name.trim();
  if (!name) {
    throw new Error("Account name is required.");
  }

  const account = {
    id: createAccountId(),
    name,
    contactName: null,
    dealsCount: 0,
    openDeals: 0,
    touchpoints: 0,
    lastContactAt: null,
    totalValueZar: 0,
    ownerName: command.owner?.trim() || "Unassigned",
    industry: command.industry?.trim() || null,
    city: command.city?.trim() || null,
    website: command.website?.trim() || null,
    employeeBand: command.employees?.trim() || null,
    notes: command.notes?.trim() || null,
  };

  dependencies.accountRepository.save(account);
  dependencies.messageBus.publish(createAccountCreatedEvent(account, dependencies.actor));

  return account;
}
