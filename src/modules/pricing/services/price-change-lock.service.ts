import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';

/** Serializes the price change work of one location until the transaction ends. */
@Injectable()
export class PriceChangeLock {
  async lock(
    tx: Prisma.TransactionClient,
    locationId: string,
  ): Promise<void> {
    await AdvisoryLock.xact(tx, 'price-change', locationId);
  }
}
