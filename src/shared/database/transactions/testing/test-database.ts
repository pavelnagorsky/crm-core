import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { ambientClient } from '../ambient-client.js';
import { runInTransaction } from '../transaction-context.js';

/** The database of a service under test: a double or a real client that follows the open transaction as the real one. */
export function testDb(client: unknown = {}): DatabaseService {
  return ambientClient(client as object) as DatabaseService;
}

/** Runs `work` as if inside `$transaction` on `client`: for a method its callers call within one. */
export function inTransaction<T>(client: unknown, work: () => T): T {
  return runInTransaction(
    {
      client: client as Prisma.TransactionClient,
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      closed: false,
      failure: null,
      afterCommit: [],
    },
    work,
  );
}
