import { Prisma } from '@prisma/client';

const orders = new Map<string, Promise<string[]>>();

/**
 * Labels of a Postgres enum type in its sort order, the order ORDER BY uses. It may differ from
 * the Prisma schema: `ADD VALUE` appends. Read once per process.
 */
export function enumOrder(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  type: string,
): Promise<string[]> {
  let order = orders.get(type);
  if (!order) {
    order = db
      .$queryRaw<{ label: string }[]>`
        SELECT e.enumlabel AS label FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = ${type}
        ORDER BY e.enumsortorder`
      .then((rows) => {
        if (!rows.length) throw new Error(`Unknown enum type ${type}`);
        return rows.map((row) => row.label);
      });
    order.catch(() => orders.delete(type));
    orders.set(type, order);
  }
  return order;
}
