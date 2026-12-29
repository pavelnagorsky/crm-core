import { Prisma } from '@prisma/client';
import { ActiveTransaction } from './interfaces/active-transaction.interface.js';
import { TransactionOptions } from './interfaces/transaction-options.interface.js';
import {
  activeTransaction,
  runEffect,
  runInTransaction,
} from './transaction-context.js';
import { withTransactionRetry } from './transaction-retry.js';

type Work = (tx: Prisma.TransactionClient) => Promise<unknown>;
type Transact = (work: unknown, options?: object) => Promise<unknown>;

/** Of the client itself, whatever transaction is open. */
const CLIENT_MEMBERS = new Set<PropertyKey>([
  '$connect',
  '$disconnect',
  '$on',
  '$extends',
]);

/**
 * The client whose queries join the transaction open around them, so nobody passes `tx`: `db.booking` is of the
 * transaction inside `$transaction` and of the pool outside. `$transaction` inside an open one joins it.
 */
export function ambientClient<T extends object>(client: T): T {
  const members = new Set<PropertyKey>(CLIENT_MEMBERS);
  // Members of a subclass (`poolStats`, the Nest hooks); its queries all start with `$` or are models.
  // Through `constructor`: a Prisma client is a proxy that hides its prototype.
  for (const name of Object.getOwnPropertyNames(client.constructor.prototype))
    if (!name.startsWith('$')) members.add(name);

  return new Proxy(client, {
    get(target, key) {
      if (key === '$transaction') return transact.bind(null, target);
      const isMember = typeof key === 'symbol' || members.has(key);
      const source = isMember
        ? target
        : (activeTransaction()?.client ?? target);
      const value = Reflect.get(source, key, source) as unknown;
      return typeof value === 'function' && String(key).startsWith('$')
        ? (value.bind(source) as unknown)
        : value;
    },
  });
}

async function transact(
  target: object,
  work: Work | Promise<unknown>[],
  options?: TransactionOptions,
): Promise<unknown> {
  const active = activeTransaction();
  if (active) return join(active, work, options);
  if (typeof work !== 'function')
    return (target as { $transaction: Transact }).$transaction(work, options);
  const { retryLabel, ...limits } = options ?? {};
  const run = () => open(target, work, options && limits);
  return retryLabel ? withTransactionRetry(retryLabel, run) : run();
}

async function open(
  target: object,
  work: Work,
  options: Omit<TransactionOptions, 'retryLabel'> | undefined,
): Promise<unknown> {
  const afterCommit: ActiveTransaction['afterCommit'] = [];
  const result = await (target as { $transaction: Transact }).$transaction(
    async (client: Prisma.TransactionClient) => {
      const active: ActiveTransaction = {
        client,
        isolationLevel:
          options?.isolationLevel ??
          Prisma.TransactionIsolationLevel.ReadCommitted,
        closed: false,
        failure: null,
        afterCommit,
      };
      try {
        const value = await runInTransaction(active, () => work(client));
        if (active.failure) throw active.failure.error;
        return value;
      } finally {
        active.closed = true;
      }
    },
    options,
  );
  for (const effect of afterCommit) await runEffect(effect);
  return result;
}

async function join(
  active: ActiveTransaction,
  work: Work | Promise<unknown>[],
  options: TransactionOptions | undefined,
): Promise<unknown> {
  const level = options?.isolationLevel;
  try {
    if (level && level !== active.isolationLevel)
      throw new Error(
        `A ${level} transaction cannot join an open ${active.isolationLevel} one`,
      );
    if (typeof work === 'function') return await work(active.client);
    const results: unknown[] = [];
    // Prisma promises are lazy: each query starts when awaited.
    for (const query of work) results.push(await query);
    return results;
  } catch (error) {
    active.failure ??= { error };
    throw error;
  }
}
