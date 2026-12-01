import { parseCurrency } from "@/core/utils/money";
import type { Account } from "@/features/accounts/domain/account";
import type { AccountRepository } from "@/features/accounts/ports/account-repository";
import { accounts as seedAccounts } from "@/lib/mock-data";

function emptyToNull(value: string) {
  const trimmed = value.trim();
  return trimmed && trimmed !== "-" && trimmed !== "—" ? trimmed : null;
}

export function createSeedAccounts(): Account[] {
  return seedAccounts.map((account) => ({
    id: account.id,
    name: account.name,
    contactName: emptyToNull(account.contact),
    dealsCount: account.dealsCount,
    openDeals: account.openDeals,
    touchpoints: account.touchpoints,
    lastContactAt: emptyToNull(account.lastContact),
    totalValueZar: parseCurrency(account.totalValue),
    ownerName: account.owner,
    industry: null,
    city: null,
    website: null,
    employeeBand: null,
    notes: null,
  }));
}

export class InMemoryAccountRepository implements AccountRepository {
  constructor(
    private readonly getAccounts: () => Account[],
    private readonly setAccounts: (updater: (current: Account[]) => Account[]) => void,
  ) {}

  list() {
    return this.getAccounts();
  }

  save(account: Account) {
    this.setAccounts((current) => [account, ...current]);
  }

  saveMany(accounts: Account[]) {
    this.setAccounts((current) => [...accounts, ...current]);
  }
}
