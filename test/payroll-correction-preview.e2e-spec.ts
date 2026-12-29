import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  PayrollPeriodStatus,
  Prisma,
  PrismaClient,
  StaffEarning,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { bookingWithItemsInclude } from '../src/modules/bookings/constants/booking-with-items.include.js';
import { UpdateBookingDto } from '../src/modules/bookings/dto/update-booking.dto.js';
import { BookingWithItems } from '../src/modules/bookings/interfaces/booking-with-items.interface.js';
import { bookingPricePatches } from '../src/modules/bookings/rules/booking-price-patches.rules.js';
import { BookingChangeDraftService } from '../src/modules/bookings/services/write/booking-change-draft.service.js';
import { BookingClientLinkService } from '../src/modules/bookings/services/write/booking-client-link.service.js';
import { BookingRepricingService } from '../src/modules/bookings/services/write/booking-repricing.service.js';
import { DomainEventMessage } from '../src/modules/domain-events/interfaces/domain-event-message.interface.js';
import { StaffCompensationService } from '../src/modules/payroll/compensation/services/staff-compensation.service.js';
import { CommissionTargetCalculator } from '../src/modules/payroll/earnings/calculators/commission-target.calculator.js';
import { EarningCalculator } from '../src/modules/payroll/earnings/calculators/earning.calculator.js';
import { StaffEarningSyncService } from '../src/modules/payroll/earnings/services/staff-earning-sync.service.js';
import { StaffEarningWriterService } from '../src/modules/payroll/earnings/services/staff-earning-writer.service.js';
import { PayrollFacade } from '../src/modules/payroll/payroll.facade.js';
import { EarningPlacementPolicy } from '../src/modules/payroll/periods/services/earning-placement.policy.js';
import { PayrollNoteData } from '../src/modules/payroll-sync/interfaces/payroll-note-data.interface.js';
import { PayrollCorrectionPreview } from '../src/modules/payroll-sync/interfaces/payroll-correction-preview.interface.js';
import { PayrollCorrectionPreviewService } from '../src/modules/payroll-sync/services/payroll-correction-preview.service.js';
import { PayrollSourceSyncService } from '../src/modules/payroll-sync/services/payroll-source-sync.service.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * The payroll correction preview against a real PostgreSQL (docs/refactoring-plan.md, D3): for a
 * completed visit of an approved month, the preview of a price change, a cancellation and a
 * deletion equals what the payroll sync writes after the change; a visit of an open month gives
 * nothing. The draft, the line builder, the calculator, the placement and the sync are the real
 * ones. Each case runs in one transaction rolled back at the end; needs a migrated database in
 * TEST_DATABASE_URL.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const TIMEZONE = 'Europe/Minsk';
const actor = { name: 'Ольга', role: AuditActorRole.OWNER };

describe.skipIf(!url)('Payroll correction preview on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  afterAll(() => db.$disconnect());

  /** The real services, every transaction of theirs taken as the test one. */
  function services(tx: Prisma.TransactionClient) {
    const inTest = {
      $transaction: (run: (client: Prisma.TransactionClient) => unknown) =>
        run(tx),
    };
    const earnings = new StaffEarningSyncService(
      new StaffCompensationService(
        testDb(tx),
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      ),
      new CommissionTargetCalculator(new EarningCalculator()),
      new EarningPlacementPolicy(testDb(db)),
      new StaffEarningWriterService(testDb(tx)),
      testDb(db),
    );
    const payroll = new PayrollFacade(
      earnings,
      {} as never,
      new EarningPlacementPolicy(testDb(db)),
      {} as never,
      {} as never,
    );
    const locations = {
      getLocalesByIds: async (ids: string[]) => {
        const rows = await tx.location.findMany({ where: { id: { in: ids } } });
        return new Map(
          rows.map((row) => [
            row.id,
            { timezone: row.timezone, currency: row.currency },
          ]),
        );
      },
    };
    const sources = new PayrollSourceSyncService(
      testDb(inTest),
      {
        findIncludingDeleted: (id: string) =>
          tx.booking.findUnique({
            where: { id },
            include: bookingWithItemsInclude,
          }),
      } as never,
      // The visit has no order.
      { soldLines: async () => null } as never,
      {} as never,
      locations as never,
      payroll,
      {} as never,
      {} as never,
    );
    const previews = new PayrollCorrectionPreviewService(
      testDb(inTest),
      sources,
      payroll,
      locations as never,
      { namesByIds: async () => new Map() } as never,
    );
    // A price change of a completed visit and the other actions need no pricing, move or client.
    const repricing = new BookingRepricingService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const drafts = new BookingChangeDraftService(
      {} as never,
      repricing,
      new BookingClientLinkService({} as never, {} as never),
      {} as never,
    );
    return { sources, previews, drafts, repricing };
  }

  /**
   * A location with a master on 30% of the charged price and a completed 50.00 visit on `day`
   * whose commission is synced; `closed`: the month of the visit is then approved.
   */
  async function world(
    tx: Prisma.TransactionClient,
    day: string,
    closed: boolean,
  ) {
    const brand = await tx.brand.create({
      data: { name: 'correction-preview e2e' },
    });
    const location = await tx.location.create({
      data: {
        brandId: brand.id,
        name: 'Центр',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: TIMEZONE,
      },
    });
    const anna = await tx.staff.create({
      data: { kind: 'PERSON', locationId: location.id, name: 'Анна' },
    });
    const service = await tx.service.create({
      data: {
        performerKind: 'PERSON',
        durationMode: 'FIXED',
        locationId: location.id,
        title: 'Стрижка',
        price: 50,
        durationMinutes: 60,
      },
    });
    await tx.staffCompensationPlan.create({
      data: {
        locationId: location.id,
        staffId: anna.id,
        effectiveFrom: TimeUtils.dateOnly('2026-01-01'),
        serviceCommissionPercent: 30,
      },
    });
    const startAt = TimeUtils.localToUtc(`${day}T12:00:00`, TIMEZONE);
    const endAt = new Date(startAt.getTime() + 3_600_000);
    const booking = await tx.booking.create({
      data: {
        number: Math.floor(Math.random() * 1000000000) + 1,
        locationId: location.id,
        startAt,
        endAt,
        status: BookingStatus.COMPLETED,
        channel: BookingChannel.MANUAL,
        clientFirstName: 'Мария',
        clientLastName: 'Тест',
        items: {
          create: {
            staffKind: 'PERSON',
            locationId: location.id,
            serviceId: service.id,
            staffId: anna.id,
            startAt,
            endAt,
            stage: 0,
            serviceTitle: service.title,
            serviceDuration: 60,
            basePrice: 50,
            staffPrice: 50,
            listPrice: 50,
            discountTotal: 0,
            chargedPrice: 50,
            staffName: anna.name,
          },
        },
      },
    });
    const month = day.slice(0, 7);
    const period = await tx.payrollPeriod.create({
      data: {
        locationId: location.id,
        startDate: TimeUtils.dateOnly(`${month}-01`),
        endDate: TimeUtils.dateOnly(
          TimeUtils.addDaysStr(`${nextMonth(month)}-01`, -1),
        ),
        currency: 'BYN',
      },
    });
    const { sources } = services(tx);
    await sources.syncBooking(booking.id, event(booking.id));
    if (closed)
      await tx.payrollPeriod.update({
        where: { id: period.id },
        data: { status: PayrollPeriodStatus.APPROVED },
      });
    const earned = await tx.staffEarning.findMany({
      where: { bookingId: booking.id },
    });
    expect(earned.map((row) => row.amount.toFixed(2))).toEqual(['15.00']);
    return { bookingId: booking.id, staffId: anna.id };
  }

  async function load(tx: Prisma.TransactionClient, bookingId: string) {
    return tx.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: bookingWithItemsInclude,
    });
  }

  /**
   * Previews `change` on the visit, saves it with `save`, runs the sync as the subscriber would
   * and returns both, the written rows summed the way the preview sums them.
   */
  async function previewThenSync(
    tx: Prisma.TransactionClient,
    bookingId: string,
    change: (old: BookingWithItems) => Promise<BookingWithItems>,
    save: (old: BookingWithItems) => Promise<unknown>,
  ) {
    const { sources, previews } = services(tx);
    const old = await load(tx, bookingId);
    const draft = await change(old);
    const preview = await inTransaction(tx, () =>
      previews.correctionsIn(draft, new Date()),
    );
    await save(old);
    const trigger = event(bookingId);
    await sources.syncBooking(bookingId, trigger);
    const written = await tx.staffEarning.findMany({
      where: { bookingId, sourceEventId: trigger.id },
    });
    return { preview: plain(preview), written: summed(written) };
  }

  async function inRolledBackTransaction(
    run: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<void> {
    await db
      .$transaction(
        async (tx) => {
          await run(tx);
          throw ROLLBACK;
        },
        { timeout: 30_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });
  }

  const today = () => TimeUtils.zonedDateStr(new Date(), TIMEZONE);

  it('a price change of a closed visit: the preview is what the sync writes', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bookingId, staffId } = await world(tx, '2026-10-15', true);
      const { drafts, repricing } = services(tx);
      const old = await load(tx, bookingId);
      const dto = {
        items: [{ id: old.items[0].id, customPrice: '30.00' }],
      } as UpdateBookingDto;

      const { preview, written } = await previewThenSync(
        tx,
        bookingId,
        (current) => drafts.update(current, dto),
        // The write of PUT bookings/:id for a custom price.
        (current) =>
          tx.booking.update({
            where: { id: bookingId },
            data: repricing.bookingWrite(
              null,
              bookingPricePatches(current, dto),
            ),
          }),
      );

      expect(preview).toEqual([
        {
          staffId,
          amount: '-6.00',
          placedOn: today(),
          correctsEarnedOn: '2026-10-15',
        },
      ]);
      expect(written).toEqual(preview);
    });
  });

  it('cancelling and deleting a closed visit: the preview is what the sync writes', async () => {
    for (const action of ['cancel', 'delete'] as const)
      await inRolledBackTransaction(async (tx) => {
        const { bookingId, staffId } = await world(tx, '2026-10-15', true);
        const { drafts } = services(tx);

        const { preview, written } = await previewThenSync(
          tx,
          bookingId,
          async (current) =>
            action === 'cancel'
              ? drafts.cancel(current)
              : drafts.delete(current),
          (current) =>
            tx.booking.update({
              where: { id: current.id },
              data:
                action === 'cancel'
                  ? { status: BookingStatus.CANCELLED, cancelledAt: new Date() }
                  : { deletedAt: new Date() },
            }),
        );

        expect(preview).toEqual([
          {
            staffId,
            amount: '-15.00',
            placedOn: today(),
            correctsEarnedOn: '2026-10-15',
          },
        ]);
        expect(written).toEqual(preview);
      });
  });

  it('a visit of an open month gives no corrections', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bookingId } = await world(tx, '2026-11-10', false);
      const { drafts, previews } = services(tx);
      const old = await load(tx, bookingId);

      await expect(
        inTransaction(tx, () =>
          previews.correctionsIn(drafts.cancel(old), new Date()),
        ),
      ).resolves.toEqual([]);
      await expect(
        inTransaction(tx, () =>
          previews.correctionsIn(drafts.delete(old), new Date()),
        ),
      ).resolves.toEqual([]);
    });
  });
});

function nextMonth(month: string): string {
  const [year, number] = month.split('-').map(Number);
  return number === 12
    ? `${year + 1}-01`
    : `${year}-${String(number + 1).padStart(2, '0')}`;
}

function event(bookingId: string): DomainEventMessage<PayrollNoteData> {
  return {
    id: randomUUID(),
    type: 'booking.updated',
    version: 1,
    occurredAt: new Date().toISOString(),
    brandId: null,
    locationId: null,
    actor,
    subject: null,
    data: { bookingId, payrollNote: 'Ошибка в цене' } as PayrollNoteData,
  };
}

function plain(rows: PayrollCorrectionPreview[]) {
  return rows.map(({ staffId, amount, placedOn, correctsEarnedOn }) => ({
    staffId,
    amount: amount.toFixed(2),
    placedOn,
    correctsEarnedOn,
  }));
}

/** Written rows by master, day and corrected day, as the preview sums them. */
function summed(rows: StaffEarning[]) {
  const sums = new Map<string, PayrollCorrectionPreview>();
  for (const row of rows) {
    const placedOn = TimeUtils.dateOnlyStr(row.earnedOn);
    const corrects = row.correctsEarnedOn
      ? TimeUtils.dateOnlyStr(row.correctsEarnedOn)
      : '';
    const key = `${row.staffId}|${placedOn}|${corrects}`;
    const sum = sums.get(key);
    if (sum) sum.amount = sum.amount.plus(row.amount);
    else
      sums.set(key, {
        staffId: row.staffId,
        staffName: '',
        amount: row.amount,
        placedOn,
        correctsEarnedOn: corrects,
      });
  }
  return plain([...sums.values()]);
}
