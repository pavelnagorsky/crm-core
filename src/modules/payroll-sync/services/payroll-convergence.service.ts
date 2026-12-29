import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { OrdersFacade } from '../../orders/orders.facade.js';
import { CommissionSyncDifference } from '../../payroll/earnings/interfaces/commission-sync-difference.interface.js';
import { PayrollSourceSyncService } from './payroll-source-sync.service.js';

/** Dry runs at once: each takes one connection of the pool. */
const PARALLEL = 4;

/** What a sync of every visit and sale of a brand would still write; empty means the commissions are up to date. */
@Injectable()
export class PayrollConvergenceService {
  constructor(
    private readonly db: DatabaseService,
    private readonly bookings: BookingsFacade,
    private readonly orders: OrdersFacade,
    private readonly sync: PayrollSourceSyncService,
  ) {}

  async differencesOfBrand(brandId: string): Promise<CommissionSyncDifference[]> {
    const [visits, sales] = await Promise.all([
      this.bookings.idsOfHappened(brandId),
      this.orders.saleIdsOfBrand(brandId),
    ]);
    const sources = [
      ...visits.map((id) => ({ id, isVisit: true })),
      ...sales.map((id) => ({ id, isVisit: false })),
    ];
    const differences: CommissionSyncDifference[] = [];
    for (let i = 0; i < sources.length; i += PARALLEL)
      for (const found of await Promise.all(
        sources
          .slice(i, i + PARALLEL)
          .map(({ id, isVisit }) =>
            this.db.$transaction(() =>
              isVisit
                ? this.sync.differencesOfBooking(id)
                : this.sync.differencesOfOrder(id),
            ),
          ),
      ))
        differences.push(...found);
    return differences;
  }
}
