import { LoyaltySaleColumns } from '../interfaces/loyalty-sale-columns.interface.js';
import { Sold } from '../interfaces/sold.interface.js';

type Nullable<T> = { [K in keyof T]: T[K] | null };

const SALE_RELATIONS = ['soldLocation', 'order', 'orderItem'] as const;

/**
 * The account with its sale columns (and the sale relations the row includes) narrowed. The
 * database guarantees them for a certificate and an abonement (`LoyaltyAccount_sale_check`); an
 * account without a sale here is a bug.
 */
export function soldAccount<T extends { id: string } & Nullable<LoyaltySaleColumns>>(
  account: T,
): Sold<T> {
  const { name, initialAmount, timezone, soldLocationId, orderId, orderItemId, issuedAt } =
    account;
  if (
    name === null ||
    initialAmount === null ||
    timezone === null ||
    soldLocationId === null ||
    orderId === null ||
    orderItemId === null ||
    issuedAt === null ||
    SALE_RELATIONS.some((key) => key in account && (account as Record<string, unknown>)[key] === null)
  )
    throw new Error(`Account ${account.id} has no sale`);
  return {
    ...account,
    name,
    initialAmount,
    timezone,
    soldLocationId,
    orderId,
    orderItemId,
    issuedAt,
  } as Sold<T>;
}
