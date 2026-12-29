import { Prisma } from '@prisma/client';
import { TransactionOptions } from '../../shared/database/transactions/interfaces/transaction-options.interface.js';

/**
 * `$transaction` of the ambient client (`ambientClient`): Prisma's, with a retry. The callback gets no client: queries of
 * `this.db` are already in the transaction, and one kept aside would write past it.
 */
export interface ITransactions {
  $transaction<P extends Prisma.PrismaPromise<any>[]>(
    queries: [...P],
    options?: Omit<TransactionOptions, 'retryLabel'>,
  ): Promise<{ [K in keyof P]: Awaited<P[K]> }>;
  $transaction<R>(
    work: () => Promise<R>,
    options?: TransactionOptions,
  ): Promise<R>;
}
