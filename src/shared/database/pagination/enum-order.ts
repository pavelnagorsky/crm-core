import { Prisma } from '@prisma/client';
import { isInTransaction } from '../transactions/transaction-context.js';

const orders = new Map<string, Promise<string[]>>();

/**
 * Labels of a Postgres enum type in its sort order, the order ORDER BY uses. It may differ from
 * the Prisma schema: `ADD VALUE` appends. Read once per process; inside a transaction it is read there and not kept, as
 * others would wait for that transaction.
 */
export function enumOrder(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  type: string,
): Promise<string[]> {
  let order = orders.get(type);
  if (!order) {
    if (isInTransaction()) return readOrder(db, type);
    order = readOrder(db, type);
    order.catch(() => orders.delete(type));
    orders.set(type, order);
  }
  return order;
}

async function readOrder(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  type: string,
): Promise<string[]> {
  const rows = await db.$queryRaw<{ label: string }[]>`
    SELECT e.enumlabel AS label FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = ${type}
    ORDER BY e.enumsortorder`;
  if (!rows.length) throw new Error(`Unknown enum type ${type}`);
  return rows.map((row) => row.label);
}
