import { PlatformRequest } from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { requestNotFound } from '../errors/request-not-found.js';

/** Two changes of one request wait for each other. */
export async function lockRequest(id: string): Promise<PlatformRequest> {
  const tx = requireTransaction();
  await tx.$executeRaw`SELECT 1 FROM "PlatformRequest" WHERE "id" = ${id} FOR UPDATE`;
  const request = await tx.platformRequest.findUnique({ where: { id } });
  if (!request) throw requestNotFound();
  return request;
}
