import { LOYALTY_REMINDER_MAX_ACCOUNTS, LOYALTY_REMINDER_RECENT_HOURS } from '../constants/loyalty-cabinet.constants.js';
import { ExpiringAccountRow } from '../interfaces/expiring-account-row.interface.js';
import { ExpiryRemindSummary } from '../interfaces/expiry-remind-summary.interface.js';

const MS_IN_HOUR = 3_600_000;

/** The data of «Напомнить всем» and its confirmation: who can be reached, who was reminded lately, who has no phone. */
export function expiryRemindSummary(
  rows: readonly ExpiringAccountRow[],
  now: Date,
): ExpiryRemindSummary {
  const reachable = rows
    .filter((row) => row.hasPhone)
    .slice(0, LOYALTY_REMINDER_MAX_ACCOUNTS);
  const since = now.getTime() - LOYALTY_REMINDER_RECENT_HOURS * MS_IN_HOUR;
  return {
    accountIds: reachable.map((row) => row.accountId),
    recentlyReminded: reachable.flatMap((row) =>
      row.remindedAt && row.remindedAt.getTime() > since
        ? [{ accountId: row.accountId, clientName: row.clientName, remindedAt: row.remindedAt }]
        : [],
    ),
    noPhone: rows.filter((row) => !row.hasPhone).length,
  };
}
