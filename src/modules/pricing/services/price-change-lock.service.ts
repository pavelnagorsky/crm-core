import { Injectable } from '@nestjs/common';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';

/** Serializes the price change work of one location until the transaction ends. */
@Injectable()
export class PriceChangeLock {
  async lock(locationId: string): Promise<void> {
    await AdvisoryLock.xact('price-change', locationId);
  }
}
