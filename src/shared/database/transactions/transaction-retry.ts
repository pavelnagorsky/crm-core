import { Logger } from '@nestjs/common';
import { PostgresErrorCode } from '../errors/postgres-error-codes.js';
import { PrismaErrorCode } from '../errors/prisma-error-codes.js';
import { isInTransaction } from './transaction-context.js';

/** Runs of a transaction at most: the first one and two retries. */
export const TRANSACTION_ATTEMPTS = 3;

const RETRIED_SQL_STATES = new Set<string>([
  PostgresErrorCode.DEADLOCK_DETECTED,
  PostgresErrorCode.SERIALIZATION_FAILURE,
]);

const logger = new Logger('TransactionRetry');

/**
 * Runs `transaction` (a whole `db.$transaction(...)` call) again when PostgreSQL rolled it back
 * on a deadlock (40P01) or a serialization failure (40001): up to `TRANSACTION_ATTEMPTS` runs
 * with a small random pause, each retry logged. Locks are taken in one order (CLAUDE.md, «Lock
 * order»), so this is only a safety net.
 *
 * Only for transactions whose callback does nothing outside the database: no HTTP, SMS, email,
 * queue or cache writes that a second run would repeat. State the callback keeps outside
 * itself must be set, not added to, on each run. Inside an open transaction it runs once: a rolled
 * back transaction is retried only as a whole.
 */
export async function withTransactionRetry<T>(
  label: string,
  transaction: () => Promise<T>,
  pause: (ms: number) => Promise<void> = sleep,
): Promise<T> {
  if (isInTransaction()) return transaction();
  for (let attempt = 1; ; attempt++) {
    try {
      return await transaction();
    } catch (error) {
      const code = transactionConflictCode(error);
      if (!code || attempt >= TRANSACTION_ATTEMPTS) throw error;
      const delayMs = retryDelayMs(attempt);
      logger.warn(
        `transaction retry: label=${label} code=${code} attempt=${attempt + 1}/${TRANSACTION_ATTEMPTS} delayMs=${delayMs}`,
      );
      await pause(delayMs);
    }
  }
}

/**
 * The code of a deadlock or a serialization failure, or null for any other error. Model
 * queries surface them as P2034; raw queries as P2010 with the SQLSTATE of the driver adapter
 * in `meta`; a commit may throw the driver adapter error itself.
 */
export function transactionConflictCode(error: unknown): string | null {
  if (!isRecord(error)) return null;
  if (error.code === PrismaErrorCode.TRANSACTION_CONFLICT)
    return PrismaErrorCode.TRANSACTION_CONFLICT;
  const adapterError =
    error.code === PrismaErrorCode.RAW_QUERY_FAILED && isRecord(error.meta)
      ? error.meta.driverAdapterError
      : error;
  const sqlState =
    isRecord(adapterError) && isRecord(adapterError.cause)
      ? adapterError.cause.originalCode
      : null;
  return typeof sqlState === 'string' && RETRIED_SQL_STATES.has(sqlState)
    ? sqlState
    : null;
}

/** 10-40 ms before the first retry, 20-80 ms before the second: two writers do not meet again. */
function retryDelayMs(attempt: number): number {
  return Math.round(attempt * (10 + Math.random() * 30));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
