/**
 * Dry run of the payroll sync over every visit and sale (docs/refactoring-plan.md, Ф2):
 *
 *   DATABASE_URL=<url> yarn payroll:convergence [limit]
 *
 * For each visit and each sale it builds the commission lines as the payroll subscriber does and
 * prints what `syncSource` would write now. Nothing is written. 0 differences means the commission
 * rows already match the visits and sales; any difference is listed with its line, master and day.
 * DATABASE_URL is read from the environment only, never from .env.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { OrderItemType, Prisma, PrismaClient } from '@prisma/client';
import { ACTIVE_LOCATION_WHERE } from '../src/shared/database/fragments/active-business.where.js';
import { bookingWithItemsInclude } from '../src/modules/bookings/constants/booking-with-items.include.js';
import { orderInclude } from '../src/modules/orders/constants/order-include.constant.js';
import { orderSoldLines } from '../src/modules/orders/rules/order-sold-lines.rules.js';
import { EarningCalculator } from '../src/modules/payroll/earnings/calculators/earning.calculator.js';
import { CommissionTargetCalculator } from '../src/modules/payroll/earnings/calculators/commission-target.calculator.js';
import { CommissionSyncDifference } from '../src/modules/payroll/earnings/interfaces/commission-sync-difference.interface.js';
import { CommissionSyncSource } from '../src/modules/payroll/earnings/interfaces/commission-sync-source.interface.js';
import { StaffEarningSyncService } from '../src/modules/payroll/earnings/services/staff-earning-sync.service.js';
import { StaffEarningWriterService } from '../src/modules/payroll/earnings/services/staff-earning-writer.service.js';
import { StaffCompensationService } from '../src/modules/payroll/compensation/services/staff-compensation.service.js';
import { EarningPlacementPolicy } from '../src/modules/payroll/periods/services/earning-placement.policy.js';
import { orderCommissionLines } from '../src/modules/payroll-sync/rules/order-commission-lines.rules.js';
import { ambientClient } from '../src/shared/database/transactions/ambient-client.js';
import { visitCommissionLines } from '../src/modules/payroll-sync/rules/visit-commission-lines.rules.js';

const SOLD_TYPES = [
  OrderItemType.PRODUCT,
  OrderItemType.CERTIFICATE,
  OrderItemType.ABONEMENT,
];

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  const limit = Number(process.argv[2] ?? 50);
  if (!url) {
    console.log('Usage: DATABASE_URL=<url> yarn payroll:convergence [limit]');
    process.exitCode = 1;
    return;
  }
  const db = ambientClient(
    new PrismaClient({
      adapter: new PrismaPg({ connectionString: url }),
    }),
  );
  // Only the reads of the sync run on a dry run: the other collaborators are never called.
  const sync = new StaffEarningSyncService(
    new StaffCompensationService(
      db as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    ),
    new CommissionTargetCalculator(new EarningCalculator()),
    new EarningPlacementPolicy(),
    new StaffEarningWriterService(db as never),
  );
  const tx = db as unknown as Prisma.TransactionClient;
  try {
    const locations = new Map(
      (
        await db.location.findMany({
          where: ACTIVE_LOCATION_WHERE,
          select: { id: true, timezone: true, currency: true },
        })
      ).map((location) => [location.id, location]),
    );
    const differences: CommissionSyncDifference[] = [];
    const check = async (source: CommissionSyncSource) =>
      differences.push(...(await sync.differences(tx, source)));

    const bookingIds = (
      await db.booking.findMany({
        where: {
          locationId: { in: [...locations.keys()] },
          OR: [{ status: 'COMPLETED' }, { earnings: { some: {} } }],
        },
        select: { id: true },
      })
    ).map((row) => row.id);
    /** Money given back per sold certificate or abonement line, as LoyaltyFacade.refundedByOrderItems. */
    const refundedOf = async (orderId: string) => {
      const entries = await db.loyaltyEntry.findMany({
        where: {
          kind: 'VOID',
          refundAmount: { not: null },
          account: { orderItem: { orderId } },
        },
        select: {
          refundAmount: true,
          account: { select: { orderItemId: true } },
        },
      });
      const refunded = new Map<string, Prisma.Decimal>();
      for (const entry of entries) {
        const itemId = entry.account.orderItemId;
        if (!itemId || !entry.refundAmount) continue;
        refunded.set(
          itemId,
          (refunded.get(itemId) ?? new Prisma.Decimal(0)).add(
            entry.refundAmount,
          ),
        );
      }
      return refunded;
    };

    for (const bookingId of bookingIds) {
      const booking = await db.booking.findUniqueOrThrow({
        where: { id: bookingId },
        include: bookingWithItemsInclude,
      });
      const location = locations.get(booking.locationId)!;
      const order = await db.order.findUnique({
        where: { bookingId },
        include: orderInclude,
      });
      await check({
        locationId: booking.locationId,
        currency: location.currency,
        timezone: location.timezone,
        scope: { bookingId },
        lines: visitCommissionLines(
          booking,
          location.timezone,
          order?.id ?? null,
        ),
      });
      if (order)
        await check({
          locationId: order.locationId,
          currency: location.currency,
          timezone: location.timezone,
          scope: { orderId: order.id },
          lines: orderCommissionLines(
            orderSoldLines(order),
            location.timezone,
            await refundedOf(order.id),
          ),
        });
    }

    const saleIds = (
      await db.order.findMany({
        where: {
          locationId: { in: [...locations.keys()] },
          bookingId: null,
          OR: [
            { items: { some: { type: { in: SOLD_TYPES } } } },
            { earnings: { some: {} } },
          ],
        },
        select: { id: true },
      })
    ).map((row) => row.id);
    for (const orderId of saleIds) {
      const order = await db.order.findUniqueOrThrow({
        where: { id: orderId },
        include: orderInclude,
      });
      const location = locations.get(order.locationId)!;
      await check({
        locationId: order.locationId,
        currency: location.currency,
        timezone: location.timezone,
        scope: { orderId },
        lines: orderCommissionLines(
          orderSoldLines(order),
          location.timezone,
          await refundedOf(order.id),
        ),
      });
    }

    const total = differences.reduce(
      (sum, difference) => sum.plus(difference.delta),
      new Prisma.Decimal(0),
    );
    console.log(
      `checked ${bookingIds.length} visits and ${saleIds.length} sales: ${differences.length} differences, sum ${total.toFixed(2)}`,
    );
    const byType = new Map<string, number>();
    for (const difference of differences)
      byType.set(difference.type, (byType.get(difference.type) ?? 0) + 1);
    for (const [type, count] of byType) console.log(`  ${type}: ${count}`);
    for (const difference of differences.slice(0, limit))
      console.log(
        `  ${difference.lineKey} ${difference.staffId} ${difference.originalOn}: rows ${difference.current.toFixed(2)}, target ${difference.target.toFixed(2)}, delta ${difference.delta.toFixed(2)}`,
      );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.log(error);
  process.exitCode = 1;
});
