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

/** The payer has paid, and a person decides what becomes of the money. Of a trial payment nobody is told. */
export const HELD_MONEY_WHERE = {
  kind: ProviderTransactionKind.PAYMENT,
  decision: TransactionDecision.NOT_APPLIED,
  resolution: null,
  reason: { not: NotAppliedReason.TEST_MODE },
} satisfies Prisma.ProviderTransactionWhereInput;

/** `HELD_MONEY_WHERE` for a row. */
export const isHeldMoney = ({
  kind,
  decision,
  resolution,
  reason,
}: Pick<
  ProviderTransaction,
  'kind' | 'decision' | 'resolution' | 'reason'
>): boolean =>
  kind === ProviderTransactionKind.PAYMENT &&
  decision === TransactionDecision.NOT_APPLIED &&
  !resolution &&
  reason !== NotAppliedReason.TEST_MODE;

/** The payment itself is wrong or is paid already: such money is only returned. */
const NEVER_APPLIED: readonly (NotAppliedReason | null)[] = [
  NotAppliedReason.MISMATCH,
  NotAppliedReason.TEST_MODE,
  NotAppliedReason.BRAND_DELETED,
  NotAppliedReason.SECOND_PAYMENT,
];

/** `row` is one of `UNRESOLVED_MONEY_WHERE`. `appliedUid`: the money that has bought what the payment was for. */
export function moneyActions(
  {
    kind,
    reason,
    parentUid,
  }: Pick<ProviderTransaction, 'kind' | 'reason' | 'parentUid'>,
  { isPaid, appliedUid }: { isPaid: boolean; appliedUid: string | null },
): MoneyAction[] {
  if (kind === ProviderTransactionKind.PAYMENT)
    return [
      MoneyAction.REFUND,
      ...(isPaid || NEVER_APPLIED.includes(reason) ? [] : [MoneyAction.APPLY]),
      MoneyAction.CLOSE,
    ];
  // Only money that bought something has an access to put in order.
  return [
    ...(appliedUid && parentUid === appliedUid ? [MoneyAction.RECORD] : []),
    MoneyAction.CLOSE,
  ];
}
