import { Prisma } from '@prisma/client';

/** The transaction open in the current asynchronous context. */
export interface ActiveTransaction {
  readonly client: Prisma.TransactionClient;
  readonly isolationLevel: Prisma.TransactionIsolationLevel;
  /** Committed or rolled back: work that outlived it must fail, not go on in the pool. */
  closed: boolean;
  /** The first failure of a joined `$transaction`: nothing commits after it, even when the caller caught it. */
  failure: { readonly error: unknown } | null;
  readonly afterCommit: (() => unknown)[];
}
