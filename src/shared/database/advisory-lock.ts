import { Prisma } from '@prisma/client';

/**
 * PostgreSQL transaction-level advisory locks: held until the transaction commits or rolls back.
 * Use them where no row exists to lock yet (a new key, a date range, a whole location).
 */
export class AdvisoryLock {
  /**
   * Takes the lock of `parts`, keyed by `hashtextextended(key, 0)`. One part is the key as is;
   * several parts are joined as a JSON array, so `('price-levels', locationId)` locks
   * `["price-levels","<id>"]`. A bigint is the lock key itself.
   */
  static async xact(
    tx: Prisma.TransactionClient,
    ...parts: [string, ...string[]] | [bigint]
  ): Promise<void> {
    const [first] = parts;
    if (typeof first === 'bigint') {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${first})`;
      return;
    }
    const key = parts.length === 1 ? first : JSON.stringify(parts);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }

  /** The same lock keyed by the 32-bit `hashtext(key)`, the hash its older callers use. */
  static async xact32(
    tx: Prisma.TransactionClient,
    key: string,
  ): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
  }
}
