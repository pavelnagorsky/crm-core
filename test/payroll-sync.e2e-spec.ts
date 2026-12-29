import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingStatus,
  EarningChangeReason,
  Prisma,
  PrismaClient,
  StaffEarningType,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { bookingWithItemsInclude } from '../src/modules/bookings/constants/booking-with-items.include.js';
import { CommissionTargetCalculator } from '../src/modules/payroll/earnings/calculators/commission-target.calculator.js';
import { EarningCalculator } from '../src/modules/payroll/earnings/calculators/earning.calculator.js';
import { CommissionSyncSource } from '../src/modules/payroll/earnings/interfaces/commission-sync-source.interface.js';
import { StaffEarningSyncService } from '../src/modules/payroll/earnings/services/staff-earning-sync.service.js';
import { StaffEarningWriterService } from '../src/modules/payroll/earnings/services/staff-earning-writer.service.js';
import { StaffCompensationService } from '../src/modules/payroll/compensation/services/staff-compensation.service.js';
import { EarningPlacementPolicy } from '../src/modules/payroll/periods/services/earning-placement.policy.js';
import { visitCommissionLines } from '../src/modules/payroll-sync/rules/visit-commission-lines.rules.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * The payroll sync against the real database (docs/refactoring-plan.md, Ф2, D2): a visit of a
 * closed period is cancelled, its commission comes back in an open period with the day it corrects,
 * a repeated event writes nothing, and the rows converge. Runs in one transaction rolled back at
 * the end; needs a migrated database in TEST_DATABASE_URL with an approved or paid period.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const actor = { name: 'Ольга', role: AuditActorRole.OWNER };

describe.skipIf(!url)('Payroll sync on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  const sync = new StaffEarningSyncService(
    new StaffCompensationService(
      testDb(db),
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    ),
    new CommissionTargetCalculator(new EarningCalculator()),
    new EarningPlacementPolicy(testDb(db)),
    new StaffEarningWriterService(testDb(db)),
    testDb(db),
  );

  afterAll(async () => {
    await db.$disconnect();
  });

  /** A completed visit with a service commission on a day of an approved or paid period. */
  async function closedVisit(tx: Prisma.TransactionClient) {
    const [row] = await tx.$queryRaw<{ bookingId: string }[]>`
      SELECT e."bookingId" FROM "StaffEarning" e
      JOIN "Booking" b ON b.id = e."bookingId"
      JOIN "PayrollPeriod" p ON p."locationId" = e."locationId"
        AND e."earnedOn" BETWEEN p."startDate" AND p."endDate"
        AND p.status IN ('APPROVED', 'PAID')
      WHERE e.type = 'SERVICE_COMMISSION' AND e."lineKey" IS NOT NULL
        AND b.status = 'COMPLETED' AND b."deletedAt" IS NULL
      ORDER BY e."earnedOn" DESC
      LIMIT 1`;
    return row?.bookingId ?? null;
  }

  async function source(
    tx: Prisma.TransactionClient,
    bookingId: string,
  ): Promise<CommissionSyncSource> {
    const booking = await tx.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: bookingWithItemsInclude,
    });
    const location = await tx.location.findUniqueOrThrow({
      where: { id: booking.locationId },
    });
    return {
      locationId: booking.locationId,
      currency: location.currency,
      timezone: location.timezone,
      scope: { bookingId },
      lines: visitCommissionLines(booking, location.timezone, null),
    };
  }

  it('cancelling a visit of a closed period takes the commission back in an open one', async () => {
    const checked = await db
      .$transaction(
        async (tx) => {
          const bookingId = await closedVisit(tx);
          if (!bookingId) return false;
          const before = await tx.staffEarning.findMany({
            where: { bookingId, type: StaffEarningType.SERVICE_COMMISSION },
          });
          const earned = before.reduce(
            (sum, row) => sum.plus(row.amount),
            new Prisma.Decimal(0),
          );
          await tx.booking.update({
            where: { id: bookingId },
            data: { status: BookingStatus.CANCELLED },
          });
          const trigger = {
            eventId: randomUUID(),
            occurredAt: new Date(),
            actor,
            note: 'Отметили не тот визит',
          };
          const cancelled = await source(tx, bookingId);

          await inTransaction(tx, () => sync.syncSource(cancelled, trigger));

          const corrections = await tx.staffEarning.findMany({
            where: { bookingId, sourceEventId: trigger.eventId },
          });
          expect(corrections.length).toBeGreaterThan(0);
          expect(
            corrections
              .reduce((sum, row) => sum.plus(row.amount), new Prisma.Decimal(0))
              .toFixed(2),
          ).toBe(earned.neg().toFixed(2));
          for (const row of corrections) {
            expect(row.changeReason).toBe(EarningChangeReason.VISIT_CANCELLED);
            expect(row.changeNote).toBe('Отметили не тот визит');
            expect(row.correctsEarnedOn).not.toBeNull();
            expect(row.earnedOn.getTime()).toBeGreaterThan(
              row.correctsEarnedOn!.getTime(),
            );
            // The new day is in no approved or paid period.
            const closed = await tx.payrollPeriod.count({
              where: {
                locationId: row.locationId,
                status: { in: ['APPROVED', 'PAID'] },
                startDate: { lte: row.earnedOn },
                endDate: { gte: row.earnedOn },
              },
            });
            expect(closed).toBe(0);
          }
          // The rows of the closed day are untouched.
          const kept = await tx.staffEarning.findMany({
            where: { id: { in: before.map((row) => row.id) } },
          });
          expect(kept.map((row) => row.amount.toFixed(2))).toEqual(
            before.map((row) => row.amount.toFixed(2)),
          );

          // The same event again, or any later dry run, finds nothing to write.
          await expect(
            inTransaction(tx, () => sync.syncSource(cancelled, trigger)),
          ).resolves.toEqual([]);
          await expect(
            inTransaction(tx, () => sync.differences(cancelled)),
          ).resolves.toEqual([]);

          // Restored: the commission comes back, again in the open period.
          await tx.booking.update({
            where: { id: bookingId },
            data: { status: BookingStatus.COMPLETED },
          });
          const restored = await source(tx, bookingId);
          const written = await inTransaction(tx, () =>
            sync.syncSource(restored, {
              ...trigger,
              eventId: randomUUID(),
              note: null,
            }),
          );
          expect(
            written
              .reduce((sum, row) => sum.plus(row.delta), new Prisma.Decimal(0))
              .toFixed(2),
          ).toBe(earned.toFixed(2));
          await expect(
            inTransaction(tx, () => sync.differences(restored)),
          ).resolves.toEqual([]);
          const today = TimeUtils.zonedDateStr(
            new Date(),
            restored.timezone,
          );
          expect(
            corrections.every(
              (row) => TimeUtils.dateOnlyStr(row.earnedOn) >= today,
            ),
          ).toBe(true);
          throw ROLLBACK;
        },
        { timeout: 30_000 },
      )
      .catch((error: unknown) => {
        if (error === ROLLBACK) return true;
        throw error;
      });
    // Without a closed period with a commission the case cannot be built here.
    if (!checked) console.log('payroll sync e2e: no closed period with a visit');
  });
});
