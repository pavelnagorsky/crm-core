import { PlatformRequest, Prisma } from '@prisma/client';
import { requestNotFound } from '../errors/request-not-found.js';

/** Two changes of one request wait for each other. */
export async function lockRequest(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<PlatformRequest> {
  await tx.$executeRaw`SELECT 1 FROM "PlatformRequest" WHERE "id" = ${id} FOR UPDATE`;
  const request = await tx.platformRequest.findUnique({ where: { id } });
  if (!request) throw requestNotFound();
  return request;
}
