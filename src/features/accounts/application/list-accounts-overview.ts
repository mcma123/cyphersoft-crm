import type { AccountRepository } from "@/features/accounts/ports/account-repository";

export function listAccountsOverview(accountRepository: AccountRepository) {
  const accounts = accountRepository.list();

  return {
    accounts,
    summary: {
      totalAccounts: accounts.length,
      openDeals: accounts.reduce((sum, account) => sum + account.openDeals, 0),
      totalDeals: accounts.reduce((sum, account) => sum + account.dealsCount, 0),
      totalTouchpoints: accounts.reduce((sum, account) => sum + account.touchpoints, 0),
    },
  };
}
