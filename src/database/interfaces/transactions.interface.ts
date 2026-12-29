import { Prisma } from '@prisma/client';
import { TransactionOptions } from '../../shared/database/transactions/interfaces/transaction-options.interface.js';

/** `$transaction` of the ambient client (`ambientClient`): Prisma's, with a retry. */
export interface ITransactions {
  $transaction<P extends Prisma.PrismaPromise<any>[]>(
    queries: [...P],
    options?: Omit<TransactionOptions, 'retryLabel'>,
  ): Promise<{ [K in keyof P]: Awaited<P[K]> }>;
  $transaction<R>(
    work: (tx: Prisma.TransactionClient) => Promise<R>,
    options?: TransactionOptions,
  ): Promise<R>;
}
