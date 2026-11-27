import type { Balance, Transfer } from "./api";

/** Match room debtors to creditors when an older API returns only net balances. */
export function allocateMemberBalances(items: Balance[]): Transfer[] {
  const debtors = items
    .filter((item) => item.net_paise < 0)
    .map((item) => [item.user_id, -item.net_paise] as [string, number])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const creditors = items
    .filter((item) => item.net_paise > 0)
    .map((item) => [item.user_id, item.net_paise] as [string, number])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const transfers: Transfer[] = [];
  let debtor = 0;
  let creditor = 0;
  while (debtor < debtors.length && creditor < creditors.length) {
    const amount = Math.min(debtors[debtor][1], creditors[creditor][1]);
    if (amount > 0) transfers.push({ from_user_id: debtors[debtor][0], to_user_id: creditors[creditor][0], amount_paise: amount });
    debtors[debtor][1] -= amount;
    creditors[creditor][1] -= amount;
    if (debtors[debtor][1] === 0) debtor += 1;
    if (creditors[creditor][1] === 0) creditor += 1;
  }
  return transfers;
}
