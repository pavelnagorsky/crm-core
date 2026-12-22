import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { ClientBookingStatsService } from '../../bookings/aggregates/services/client-booking-stats.service.js';
import { ClientActivitySnapshot } from '../../bookings/interfaces/client-activity-snapshot.interface.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { ClientSpendTotal } from '../../orders/aggregates/interfaces/client-spend-total.interface.js';
import { ClientOrderStatsService } from '../../orders/aggregates/services/client-order-stats.service.js';
import { CLIENT_ACTIVITY_SYNC_BATCH } from '../constants/client-activity.constants.js';
import { clientActivityDates } from '../rules/client-segment.rules.js';

/**
 * Keeps the client activity read model (`ClientActivity`, `ClientSpend`): visits, the last and
 * the next visit, the favourite master and the money per currency. Each sync recomputes the
 * whole row from bookings and orders, so a repeated or reordered event gives the same result.
 */
@Injectable()
export class ClientActivityService {
  constructor(
    private readonly db: DatabaseService,
    private readonly bookings: ClientBookingStatsService,
    private readonly orders: ClientOrderStatsService,
  ) {}

  /**
   * Recomputes the clients in the caller's transaction. Takes the subject lock of each client
   * in id order, so syncs of one client run one at a time. Unknown (deleted) clients are skipped.
   */
  async sync(
    tx: Prisma.TransactionClient,
    clientIds: readonly (string | null | undefined)[],
    now = new Date(),
  ): Promise<string[]> {
    const ids = [
      ...new Set(clientIds.filter((id): id is string => Boolean(id))),
    ].sort();
    for (const id of ids)
      await withSubjectLock(tx, { type: AuditEntity.CLIENT, id });
    const synced: string[] = [];
    for (const id of ids) {
      const client = await tx.client.findUnique({
        where: { id },
        select: { brandId: true },
      });
      if (!client) continue;
      const snapshot = await this.bookings.activitySnapshot(id, now, tx);
      const spend = await this.orders.spendByCurrency(id, tx);
      await this.write(tx, id, client.brandId, snapshot, spend, now);
      synced.push(id);
    }
    return synced;
  }

  /**
   * Recomputes the clients in transactions of `CLIENT_ACTIVITY_SYNC_BATCH`, for the nightly
   * reconciliation and the backfill. Returns how many were synced.
   */
  async syncInBatches(
    clientIds: readonly string[],
    now = new Date(),
  ): Promise<number> {
    let synced = 0;
    for (let at = 0; at < clientIds.length; at += CLIENT_ACTIVITY_SYNC_BATCH) {
      const batch = clientIds.slice(at, at + CLIENT_ACTIVITY_SYNC_BATCH);
      synced += (
        await withTransactionRetry('client-activity-batch', () =>
          this.db.$transaction((tx) => this.sync(tx, batch, now)),
        )
      ).length;
    }
    return synced;
  }

  /** Recomputes every client of the brand, page by page. Returns how many were synced. */
  async syncBrand(brandId: string, now = new Date()): Promise<number> {
    let synced = 0;
    let after: string | undefined;
    for (;;) {
      const page = await this.db.client.findMany({
        where: { brandId, ...(after && { id: { gt: after } }) },
        orderBy: { id: 'asc' },
        select: { id: true },
        take: CLIENT_ACTIVITY_SYNC_BATCH * 10,
      });
      if (page.length === 0) return synced;
      synced += await this.syncInBatches(
        page.map((client) => client.id),
        now,
      );
      after = page[page.length - 1].id;
    }
  }

  /** Clients whose next booking has started: the visit happened, was missed or moved. */
  async passedNextBookingClientIds(now: Date): Promise<string[]> {
    const rows = await this.db.clientActivity.findMany({
      where: { nextBookingAt: { lte: now } },
      select: { clientId: true },
    });
    return rows.map((row) => row.clientId);
  }

  private async write(
    tx: Prisma.TransactionClient,
    clientId: string,
    brandId: string,
    snapshot: ClientActivitySnapshot,
    spend: readonly ClientSpendTotal[],
    now: Date,
  ): Promise<void> {
    const dates = clientActivityDates(
      snapshot.firstVisitDay,
      snapshot.lastVisitDay,
      snapshot.visitsCount,
    );
    const day = (value: string | null) =>
      value === null ? null : TimeUtils.dateOnly(value);
    const row = {
      brandId,
      visitsCount: snapshot.visitsCount,
      firstVisitAt: snapshot.firstVisitAt,
      lastVisitAt: snapshot.lastVisitAt,
      firstVisitDay: day(snapshot.firstVisitDay),
      lastVisitDay: day(snapshot.lastVisitDay),
      lastVisitLocationId: snapshot.lastVisitLocationId,
      lastStaffId: snapshot.lastStaffId,
      lastStaffName: snapshot.lastStaffName,
      favouriteStaffId: snapshot.favouriteStaffId,
      avgIntervalDays: dates.avgIntervalDays,
      sleepingFrom: day(dates.sleepingFrom),
      goneFrom: day(dates.goneFrom),
      nextBookingAt: snapshot.nextBookingAt,
      nextBookingId: snapshot.nextBookingId,
      nextBookingLocationId: snapshot.nextBookingLocationId,
      syncedAt: now,
    };
    await tx.clientActivity.upsert({
      where: { clientId },
      create: { clientId, ...row },
      update: row,
    });

    await tx.clientSpend.deleteMany({
      where: {
        clientId,
        currency: { notIn: spend.map((total) => total.currency) },
      },
    });
    for (const total of spend)
      await tx.clientSpend.upsert({
        where: { clientId_currency: { clientId, currency: total.currency } },
        create: { clientId, currency: total.currency, total: total.total },
        update: { total: total.total },
      });
  }
}
