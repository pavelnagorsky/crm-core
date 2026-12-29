import { AsyncLocalStorage } from 'node:async_hooks';
import { Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ActiveTransaction } from './interfaces/active-transaction.interface.js';

const transactions = new AsyncLocalStorage<ActiveTransaction>();
const logger = new Logger('TransactionContext');

/**
 * The transaction this code runs in, or undefined. Throws when it is over: a promise nobody awaited or a timer started
 * inside it would otherwise write past the operation it belongs to.
 */
export function activeTransaction(): ActiveTransaction | undefined {
  const active = transactions.getStore();
  if (active?.closed)
    throw new Error(
      'The transaction of this code is over: await everything started inside $transaction',
    );
  return active;
}

export function isInTransaction(): boolean {
  return activeTransaction() !== undefined;
}

/** The client of the open transaction. For locks and writes that mean nothing outside of one. */
export function requireTransaction(): Prisma.TransactionClient {
  const active = activeTransaction();
  if (!active) throw new Error('This code must run inside $transaction');
  return active.client;
}

/** Runs `work`, with everything it awaits, in the transaction. Only `ambientClient` opens one. */
export function runInTransaction<T>(
  active: ActiveTransaction,
  work: () => T,
): T {
  return transactions.run(active, work);
}

/**
 * Runs `effect` once the open transaction has committed, before its `$transaction` returns; at once when none is open.
 * Dropped on a rollback. The change is already saved, so a failure is logged and fails nothing.
 */
export async function afterCommit(effect: () => unknown): Promise<void> {
  const active = activeTransaction();
  if (active) active.afterCommit.push(effect);
  else await runEffect(effect);
}

export async function runEffect(effect: () => unknown): Promise<void> {
  try {
    await effect();
  } catch (error) {
    logger.error(
      `after commit: ${error instanceof Error ? error.message : String(error)}`,
      error instanceof Error ? error.stack : undefined,
    );
  }
}
