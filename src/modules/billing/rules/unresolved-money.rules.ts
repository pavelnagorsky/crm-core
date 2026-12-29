import {
  NotAppliedReason,
  Prisma,
  ProviderTransaction,
  ProviderTransactionKind,
  TransactionDecision,
} from '@prisma/client';
import { MoneyAction } from '../enums/money-action.enum.js';

/** Money that came and went back. */
export const TAKEN_BACK_KINDS: ProviderTransactionKind[] = [
  ProviderTransactionKind.REFUND,
  ProviderTransactionKind.CHARGEBACK,
];

/** «Разобрать»: money that bought nothing or went back past us, and nobody has decided about it. */
export const UNRESOLVED_MONEY_WHERE = {
  resolution: null,
  OR: [
    { decision: TransactionDecision.NOT_APPLIED },
    { kind: { in: TAKEN_BACK_KINDS }, refund: null },
  ],
} satisfies Prisma.ProviderTransactionWhereInput;

/** The payment itself is wrong or is paid already: such money is only returned. */
const NEVER_APPLIED: readonly (NotAppliedReason | null)[] = [
  NotAppliedReason.MISMATCH,
  NotAppliedReason.TEST_MODE,
  NotAppliedReason.BRAND_DELETED,
  NotAppliedReason.SECOND_PAYMENT,
];

/** `row` is one of `UNRESOLVED_MONEY_WHERE`. `isApplied`: the payment it belongs to has bought something. */
export function moneyActions(
  { kind, reason }: Pick<ProviderTransaction, 'kind' | 'reason'>,
  isApplied: boolean,
): MoneyAction[] {
  if (kind === ProviderTransactionKind.PAYMENT)
    return [
      MoneyAction.REFUND,
      ...(isApplied || NEVER_APPLIED.includes(reason)
        ? []
        : [MoneyAction.APPLY]),
      MoneyAction.CLOSE,
    ];
  return [...(isApplied ? [MoneyAction.RECORD] : []), MoneyAction.CLOSE];
}
