import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../database/database.service.js';
import { BonusLevelWindow } from '../interfaces/bonus-level-window.interface.js';
import { BonusPreviewRow } from '../interfaces/bonus-preview-row.interface.js';
import { ClientSpend } from '../interfaces/client-spend.interface.js';
import { PurchaseSource } from '../interfaces/purchase-source.interface.js';
import { purchaseAmounts } from '../rules/purchase-amounts.rules.js';

/**
 * Reads of the purchases (docs/loyalty-stage2-api.md, section 3): the base of accrual, levels and
 * the setup hints. Only active purchases count anywhere.
 */
@Injectable()
export class LoyaltyPurchasesService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Purchases of these sources that have none yet, with amounts and no accrual rule: the backfill
   * of past visits and sales (docs/loyalty-stage2-api.md, «Заполнение покупок»). Sources without a
   * client are skipped. Returns how many were written.
   */
  async insertMissing(
    brandId: string,
    sources: readonly PurchaseSource[],
  ): Promise<number> {
    requireTransaction();
    const data = sources.flatMap((source) =>
      source.clientId
        ? [
            {
              brandId,
              clientId: source.clientId,
              source: source.source,
              bookingId: source.bookingId,
              orderId: source.orderId,
              locationId: source.locationId,
              occurredAt: source.occurredAt,
              ...purchaseAmounts(source),
            },
          ]
        : [],
    );
    if (!data.length) return 0;
    const { count } = await this.db.loyaltyPurchase.createMany({
      data,
      skipDuplicates: true,
    });
    return count;
  }

  /** Σ spendAmount per client in the window, by client id after `afterClientId`, at most `take`. */
  async spendPage(
    brandId: string,
    window: BonusLevelWindow,
    afterClientId: string | null,
    take: number,
  ): Promise<ClientSpend[]> {
    const rows = await this.db.loyaltyPurchase.groupBy({
      by: ['clientId'],
      where: {
        ...activeIn(brandId, window),
        ...(afterClientId ? { clientId: { gt: afterClientId } } : {}),
      },
      _sum: { spendAmount: true },
      orderBy: { clientId: 'asc' },
      take,
    });
    return rows.map((row) => ({
      clientId: row.clientId,
      spend: row._sum.spendAmount ?? new Prisma.Decimal(0),
    }));
  }

  /** Σ spendAmount of the client's active purchases in the window. */
  async spendOf(
    brandId: string,
    clientId: string,
    window: BonusLevelWindow,
  ): Promise<Prisma.Decimal> {
    const row = await this.db.loyaltyPurchase.aggregate({
      where: { ...activeIn(brandId, window), clientId },
      _sum: { spendAmount: true },
    });
    return row._sum.spendAmount ?? new Prisma.Decimal(0);
  }

  /** Clients of the brand with active purchases in the window: the reach of the bonus notices. */
  async activeClientIds(
    brandId: string,
    window: BonusLevelWindow,
  ): Promise<string[]> {
    const rows = await this.db.loyaltyPurchase.findMany({
      where: activeIn(brandId, window),
      distinct: ['clientId'],
      select: { clientId: true },
    });
    return rows.map((row) => row.clientId);
  }

  /** occurredAt of the client's last active purchase in the brand; null without one. */
  async lastActiveAt(brandId: string, clientId: string): Promise<Date | null> {
    const row = await this.db.loyaltyPurchase.aggregate({
      where: { brandId, clientId, active: true },
      _max: { occurredAt: true },
    });
    return row._max.occurredAt;
  }

  /** The location of the client's last active purchase in the brand; null without one. */
  async lastActiveLocationId(
    brandId: string,
    clientId: string,
  ): Promise<string | null> {
    const row = await this.db.loyaltyPurchase.findFirst({
      where: { brandId, clientId, active: true },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      select: { locationId: true },
    });
    return row?.locationId ?? null;
  }

  /** Clients with an active purchase in the window. */
  async clientIds(
    brandId: string,
    window: BonusLevelWindow,
  ): Promise<string[]> {
    const rows = await this.db.loyaltyPurchase.findMany({
      where: activeIn(brandId, window),
      select: { clientId: true },
      distinct: ['clientId'],
    });
    return rows.map((row) => row.clientId);
  }

  /** Active purchases at these locations in [from, to). */
  previewRows(
    locationIds: readonly string[],
    from: Date,
    to: Date,
  ): Promise<BonusPreviewRow[]> {
    return this.db.loyaltyPurchase.findMany({
      where: {
        locationId: { in: [...locationIds] },
        active: true,
        occurredAt: { gte: from, lt: to },
      },
      select: {
        source: true,
        occurredAt: true,
        servicesAmount: true,
        prepaidAmount: true,
        productsAmount: true,
        spendAmount: true,
      },
    });
  }
}

function activeIn(
  brandId: string,
  window: BonusLevelWindow,
): Prisma.LoyaltyPurchaseWhereInput {
  return {
    brandId,
    active: true,
    occurredAt: { gte: window.from, lt: window.to },
  };
}
