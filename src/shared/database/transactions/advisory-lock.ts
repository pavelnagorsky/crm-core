import { requireTransaction } from './transaction-context.js';

/**
 * PostgreSQL transaction-level advisory locks: held until the transaction commits or rolls back.
 * Use them where no row exists to lock yet (a new key, a date range, a whole location).
 */
export class AdvisoryLock {
  /**
   * Locks `[scope, ...ids]`, keyed by `hashtextextended` of the parts as a JSON array:
   * `('price-levels', locationId)` locks `["price-levels","<id>"]`.
   */
  static async xact(scope: string, ...ids: string[]): Promise<void> {
    const tx = requireTransaction();
    const key = JSON.stringify([scope, ...ids]);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }

  /**
   * The shared form of `xact` on the same key: shared holders run together, an `xact` holder
   * waits for them and they for it.
   */
  static async xactShared(scope: string, ...ids: string[]): Promise<void> {
    const tx = requireTransaction();
    const key = JSON.stringify([scope, ...ids]);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${key}, 0))`;
  }
}
