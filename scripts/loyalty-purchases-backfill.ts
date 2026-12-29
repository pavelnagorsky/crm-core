/**
 * Fills the bonus purchases (LoyaltyPurchase) of the last 13 months for every active brand:
 * completed visits and standing sales with a client (docs/loyalty-stage2-api.md, «Заполнение
 * покупок»):
 *
 *   DATABASE_URL=<url> yarn loyalty-purchases:backfill [brandId]
 *
 * Run once after the loyalty_bonuses migration. Writes amounts only: no accrual rule, no journal
 * lines. Safe to repeat: a visit or sale that has a purchase is skipped.
 * DATABASE_URL is read from the environment only, never from .env.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { BookingStatus, OrderStatus, Prisma, PrismaClient } from '@prisma/client';
import { ACTIVE_BRAND_WHERE } from '../src/shared/database/fragments/active-business.where.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';
import { BookingsFacade } from '../src/modules/bookings/bookings.facade.js';
import { BookingReadService } from '../src/modules/bookings/services/read/booking-read.service.js';
import { CertificateOrderReadsService } from '../src/modules/loyalty/services/certificate-order-reads.service.js';
import { LoyaltyFacade } from '../src/modules/loyalty/loyalty.facade.js';
import { BONUS_BACKFILL_MONTHS } from '../src/modules/loyalty-bonuses/constants/loyalty-bonuses.constants.js';
import { LoyaltyPurchasesService } from '../src/modules/loyalty-bonuses/services/loyalty-purchases.service.js';
import { PurchaseSourceReader } from '../src/modules/loyalty-bonuses/services/purchase-source.reader.js';
import { OrdersFacade } from '../src/modules/orders/orders.facade.js';
import { orderPurchaseLines } from '../src/modules/orders/rules/order-purchase-lines.rules.js';
import { OrderPersistenceService } from '../src/modules/orders/services/order-persistence.service.js';
import { PaymentReadService } from '../src/modules/payments/services/payment-read.service.js';
import { ambientClient } from '../src/shared/database/transactions/ambient-client.js';
import { PaymentsFacade } from '../src/modules/payments/payments.facade.js';

/** Visits or sales of one transaction. */
const BATCH = 200;

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  const onlyBrandId = process.argv[2];
  if (!url) {
    console.log('Usage: DATABASE_URL=<url> yarn loyalty-purchases:backfill [brandId]');
    process.exitCode = 1;
    return;
  }
  const db = ambientClient(
    new PrismaClient({
      adapter: new PrismaPg({ connectionString: url }),
    }),
  );
  const reader = purchaseReader(db);
  const purchases = new LoyaltyPurchasesService(db as never);
  const since = TimeUtils.addMonthsInTz(new Date(), -BONUS_BACKFILL_MONTHS, 'UTC');
  try {
    const brands = await db.brand.findMany({
      where: onlyBrandId
        ? { id: onlyBrandId, ...ACTIVE_BRAND_WHERE }
        : ACTIVE_BRAND_WHERE,
      select: { id: true, name: true },
      orderBy: { id: 'asc' },
    });
    let total = 0;
    for (const brand of brands) {
      const existing = await db.loyaltyPurchase.findMany({
        where: { brandId: brand.id },
        select: { bookingId: true, orderId: true },
      });
      const done = new Set(existing.flatMap((row) => [row.bookingId, row.orderId]));
      const missing = (rows: { id: string }[]) => rows.filter((row) => !done.has(row.id));
      const visits = missing(await db.booking.findMany({
        where: {
          location: { brandId: brand.id, deletedAt: null },
          status: BookingStatus.COMPLETED,
          deletedAt: null,
          clientId: { not: null },
          startAt: { gte: since },
        },
        select: { id: true },
        orderBy: { id: 'asc' },
      }));
      const sales = missing(await db.order.findMany({
        where: {
          location: { brandId: brand.id, deletedAt: null },
          bookingId: null,
          status: OrderStatus.ACTIVE,
          clientId: { not: null },
          occurredAt: { gte: since },
        },
        select: { id: true },
        orderBy: { id: 'asc' },
      }));
      let written = 0;
      for (let start = 0; start < visits.length; start += BATCH)
        written += await db.$transaction(async (tx) => {
          const sources = await Promise.all(
            visits
              .slice(start, start + BATCH)
              .map(({ id }) => reader.readVisit(tx, id)),
          );
          return purchases.insertMissing(tx, brand.id, sources.flatMap((s) => (s ? [s] : [])));
        });
      for (let start = 0; start < sales.length; start += BATCH)
        written += await db.$transaction(async (tx) => {
          const sources = await Promise.all(
            sales
              .slice(start, start + BATCH)
              .map(({ id }) => reader.readSale(tx, id)),
          );
          return purchases.insertMissing(tx, brand.id, sources.flatMap((s) => (s ? [s] : [])));
        });
      total += written;
      console.log(
        `${brand.name} (${brand.id}): ${written} purchases of ${visits.length} visits and ${sales.length} sales`,
      );
    }
    console.log(`Done: ${brands.length} brands, ${total} purchases`);
  } finally {
    await db.$disconnect();
  }
}

/**
 * The reader with the facades it calls built over their read services: the script has no Nest
 * container, and the other collaborators of these facades are never called.
 */
function purchaseReader(db: PrismaClient): PurchaseSourceReader {
  const bookingReads = new BookingReadService(db as never);
  const orderReads = new OrderPersistenceService(db as never, {} as never);
  const certificateReads = new CertificateOrderReadsService(db as never, {
    get: () => ({ domain: '' }),
  } as never);
  const paymentReads = new PaymentReadService(db as never, {
    certificateCodes: async () => new Map(),
  } as never);
  const bookings = {
    findIncludingDeleted: (tx: Prisma.TransactionClient, id: string) =>
      bookingReads.findIncludingDeleted(tx, id),
  } as unknown as BookingsFacade;
  const orders = {
    purchaseLines: async (
      tx: Prisma.TransactionClient,
      ref: { orderId: string } | { bookingId: string },
    ) => {
      const order = await orderReads.findAnyInTransaction(tx, ref);
      return order ? orderPurchaseLines(order) : null;
    },
  } as unknown as OrdersFacade;
  const payments = {
    totalsByOrders: (ids: readonly string[], tx?: Prisma.TransactionClient) =>
      paymentReads.totalsByOrders(ids, tx),
  } as unknown as PaymentsFacade;
  const loyalty = {
    refundedByOrderItems: (ids: readonly string[], tx?: Prisma.TransactionClient) =>
      certificateReads.refundedByOrderItems(ids, tx),
  } as unknown as LoyaltyFacade;
  return new PurchaseSourceReader(bookings, orders, payments, loyalty);
}

main().catch((error: unknown) => {
  console.log(error);
  process.exitCode = 1;
});
