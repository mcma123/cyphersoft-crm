import type { Account } from "@/features/accounts/domain/account";

export interface AccountRepository {
  list(): Account[];
  save(account: Account): void;
  saveMany(accounts: Account[]): void;
}
