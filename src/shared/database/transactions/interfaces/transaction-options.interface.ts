import { Prisma } from '@prisma/client';

export interface TransactionOptions {
  isolationLevel?: Prisma.TransactionIsolationLevel;
  /** A joined transaction lives by the limits of the outer one. */
  maxWait?: number;
  timeout?: number;
  /**
   * Runs the whole transaction again on a deadlock (`withTransactionRetry`) and names it in the log. Only for work that
   * does nothing outside the database: a second run would repeat it.
   */
  retryLabel?: string;
}
