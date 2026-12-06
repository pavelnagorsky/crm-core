import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';

function hash(value: object): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

/**
 * The request of «Добавить начисление» under its client key: a retry with the same values gets
 * the first row, other values with the key are a conflict. The day as asked (null: today), so a
 * retry after midnight is still the same request.
 */
export function manualEarningRequestHash(intent: {
  staffId: string;
  type: string;
  amount: Prisma.Decimal;
  reason: string;
  earnedOn: string | null;
}): string {
  return hash({
    kind: 'manual',
    staffId: intent.staffId,
    type: intent.type,
    amount: MoneyUtils.format(intent.amount),
    reason: intent.reason.trim(),
    earnedOn: intent.earnedOn,
  });
}

/** The request of a correction of an approved result under its client key. */
export function periodCorrectionRequestHash(intent: {
  resultId: string;
  amount: Prisma.Decimal;
  reason: string;
}): string {
  return hash({
    kind: 'correction',
    resultId: intent.resultId,
    amount: MoneyUtils.format(intent.amount),
    reason: intent.reason.trim(),
  });
}
