import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  PayrollPeriodStatus,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { bookingWithItemsInclude } from '../src/modules/bookings/constants/booking-with-items.include.js';
import { BookingCompleted } from '../src/modules/bookings/events/booking.events.js';
import { deadLetterQueueOf } from '../src/modules/domain-events/constants/domain-events.constants.js';
import { DomainEventsFacade } from '../src/modules/domain-events/domain-events.facade.js';
import { DomainEventMessage } from '../src/modules/domain-events/interfaces/domain-event-message.interface.js';
import { DomainEventDeadLetters } from '../src/modules/domain-events/services/domain-event-dead-letters.service.js';
import { DomainEventPublisher } from '../src/modules/domain-events/services/domain-event-publisher.service.js';
import { toMessage } from '../src/modules/domain-events/services/domain-event-relay.service.js';
import { StaffCompensationService } from '../src/modules/payroll/compensation/services/staff-compensation.service.js';
import { CommissionTargetCalculator } from '../src/modules/payroll/earnings/calculators/commission-target.calculator.js';
import { EarningCalculator } from '../src/modules/payroll/earnings/calculators/earning.calculator.js';
import { StaffEarningSyncService } from '../src/modules/payroll/earnings/services/staff-earning-sync.service.js';
import { StaffEarningWriterService } from '../src/modules/payroll/earnings/services/staff-earning-writer.service.js';
import { StaffEarningsService } from '../src/modules/payroll/earnings/services/staff-earnings.service.js';
import { PayrollFacade } from '../src/modules/payroll/payroll.facade.js';
import { PayrollCalculator } from '../src/modules/payroll/periods/calculators/payroll.calculator.js';
import { EarningPlacementPolicy } from '../src/modules/payroll/periods/services/earning-placement.policy.js';
import { PayrollCalculationService } from '../src/modules/payroll/periods/services/payroll-calculation.service.js';
import { PayrollPeriodLockService } from '../src/modules/payroll/periods/services/payroll-period-lock.service.js';
import { PayrollPeriodService } from '../src/modules/payroll/periods/services/payroll-period.service.js';
import { PayrollSyncFailureKind } from '../src/modules/payroll-sync/enums/payroll-sync-failure-kind.enum.js';
import { PayrollNoteData } from '../src/modules/payroll-sync/interfaces/payroll-note-data.interface.js';
import { PayrollSourceSyncService } from '../src/modules/payroll-sync/services/payroll-source-sync.service.js';
import { PayrollSyncFailuresService } from '../src/modules/payroll-sync/services/payroll-sync-failures.service.js';
import { PayrollEarningsSubscriber } from '../src/modules/payroll-sync/subscribers/payroll-earnings.subscriber.js';
import { AppRole } from '../src/shared/enums/app-role.enum.js';
import { JobQueueService } from '../src/shared/queue/job-queue.service.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * Changes after a calculation and given-up payroll events against a real PostgreSQL and pg-boss
 * (decided 2026-12-06):
 * - a visit price changes after the period was calculated: the period page sees the difference,
 *   approval moves it to the next open period as a correction, the approved period equals its
 *   results;
 * - a payroll event in the dead-letter queue: the period page lists the visit, the automatic
 *   replay hands it over again, the commission lands as a correction in an open period.
 * The data lives in one transaction rolled back at the end; the pg-boss queues are unique to the run
 * and removed afterwards. Needs a migrated database in TEST_DATABASE_URL.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const TIMEZONE = 'Europe/Minsk';
const actor = { name: 'Ольга', role: AuditActorRole.OWNER };
const run = randomUUID().slice(0, 8);

describe.skipIf(!url)('Payroll uncounted earnings on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  const jobQueue = new JobQueueService(
    new ConfigService({ app: { role: AppRole.WORKER }, database: { url } }),
  );
  /** Stands for `payroll.earnings`: a dev worker on the same database must not take its jobs. */
  const queue = `e2e-payroll-${run}.earnings`;

  beforeAll(async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await jobQueue.onModuleInit();
    expect(jobQueue.ready).toBe(true);
    await jobQueue.boss.createQueue(deadLetterQueueOf(queue));
    await jobQueue.boss.createQueue(queue, {
      deadLetter: deadLetterQueueOf(queue),
    });
  });

  afterAll(async () => {
    await jobQueue.boss.deleteQueue(queue).catch(() => undefined);
    await jobQueue.boss
      .deleteQueue(deadLetterQueueOf(queue))
      .catch(() => undefined);
    await jobQueue.onApplicationShutdown();
    await db.$disconnect();
    vi.restoreAllMocks();
  });

  /** The real services, every transaction of theirs taken as the test one. */
  function services(tx: Prisma.TransactionClient) {
    const inTest = new Proxy(tx, {
      get: (target, key) =>
        key === '$transaction'
          ? (work: (client: Prisma.TransactionClient) => unknown) => work(tx)
          : target[key as keyof typeof target],
    });
    const placement = new EarningPlacementPolicy(testDb(db));
    const writer = new StaffEarningWriterService(testDb(inTest));
    const compensation = new StaffCompensationService(
      testDb(inTest),
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const sync = new StaffEarningSyncService(
      compensation,
      new CommissionTargetCalculator(new EarningCalculator()),
      placement,
      writer,
      testDb(db),
    );
    const payroll = new PayrollFacade(
      sync,
      {} as never,
      placement,
      compensation,
      {} as never,
    );
    const locale = async (id: string) => {
      const row = await tx.location.findUniqueOrThrow({ where: { id } });
      return { timezone: row.timezone, currency: row.currency };
    };
    const locations = {
      getLocale: locale,
      getLocalesByIds: async (ids: string[]) =>
        new Map(
          await Promise.all(
            ids.map(async (id) => [id, await locale(id)] as const),
          ),
        ),
    };
    const staff = {
      listInLocation: (locationId: string) =>
        tx.staff.findMany({ where: { locationId } }),
      namesByIds: async (ids: string[]) =>
        new Map(
          (await tx.staff.findMany({ where: { id: { in: ids } } })).map(
            (row) => [row.id, row.name] as const,
          ),
        ),
    };
    const bookings = {
      findIncludingDeleted: (id: string) =>
        tx.booking.findUnique({
          where: { id },
          include: bookingWithItemsInclude,
        }),
    };
    const publisher = { publish: async () => 'event' };
    const earnings = new StaffEarningsService(
      testDb(inTest),
      new EarningCalculator(),
      staff as never,
      locations as never,
      publisher as never,
      writer,
      placement,
    );
    const locks = new PayrollPeriodLockService(testDb(db));
    const periods = new PayrollPeriodService(
      testDb(inTest),
      earnings,
      locations as never,
      publisher as never,
      new PayrollCalculationService(
        testDb(inTest),
        earnings,
        compensation,
        new PayrollCalculator(new EarningCalculator()),
        staff as never,
        { listPeopleShifts: async () => [] } as never,
        locks,
      ),
      locks,
      { assertSynced: async () => undefined } as never,
    );
    const sources = new PayrollSourceSyncService(
      testDb(inTest),
      bookings as never,
      // The visit has no order.
      { soldLines: async () => null } as never,
      {} as never,
      locations as never,
      payroll,
      {} as never,
      {} as never,
    );
    const events = new DomainEventsFacade(testDb(inTest), {} as never);
    // The period page asks about `payroll.earnings`; here that is the queue of the run.
    const failures = new PayrollSyncFailuresService(
      testDb(inTest),
      {
        failed: (_queue: string, locationId: string) =>
          events.failed(queue, locationId),
      } as never,
      bookings as never,
      { soldLines: async () => null } as never,
      {} as never,
      locations as never,
      staff as never,
      {} as never,
    );
    const deadLetters = new DomainEventDeadLetters(testDb(inTest), jobQueue);
    deadLetters.watch(queue);
    return {
      periods,
      earnings,
      sources,
      events,
      failures,
      deadLetters,
      subscriber: new PayrollEarningsSubscriber(sources),
    };
  }

  const today = () => TimeUtils.zonedDateStr(new Date(), TIMEZONE);
  const lastMonth = () => previousMonth(today().slice(0, 7));

  /** A location with Анна on 30% of the price and a completed 50.00 visit on `day`. */
  async function world(tx: Prisma.TransactionClient, day: string) {
    const brand = await tx.brand.create({ data: { name: 'uncounted e2e' } });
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
        effectiveFrom: TimeUtils.dateOnly('2020-01-01'),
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
      include: { items: true },
    });
    return { locationId: location.id, staffId: anna.id, booking };
  }

  function period(
    tx: Prisma.TransactionClient,
    locationId: string,
    month: string,
    status: PayrollPeriodStatus = PayrollPeriodStatus.DRAFT,
  ) {
    return tx.payrollPeriod.create({
      data: {
        locationId,
        startDate: TimeUtils.dateOnly(`${month}-01`),
        endDate: TimeUtils.dateOnly(
          TimeUtils.addDaysStr(`${nextMonth(month)}-01`, -1),
        ),
        currency: 'BYN',
        status,
      },
    });
  }

  async function inRolledBackTransaction(
    work: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<void> {
    await db
      .$transaction(
        async (tx) => {
          await work(tx);
          throw ROLLBACK;
        },
        { timeout: 30_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });
  }

  it('a price change after the calculation is shown, and approval moves it to the next open period', async () => {
    await inRolledBackTransaction(async (tx) => {
      const day = `${lastMonth()}-10`;
      const { locationId, staffId, booking } = await world(tx, day);
      const { periods, sources } = services(tx);
      const closing = await period(tx, locationId, lastMonth());
      await period(tx, locationId, today().slice(0, 7));
      await sources.syncBooking(booking.id, event(booking.id));

      await periods.calculate(closing.id, actor);
      await expect(periods.uncounted(closing.id)).resolves.toEqual([]);

      // 50.00 -> 80.00 after the calculation: +9.00 for Анна on the day of the visit.
      await tx.bookingItem.update({
        where: { id: booking.items[0].id },
        data: { customPrice: 80 },
      });
      await sources.syncBooking(booking.id, event(booking.id));
      const uncounted = await periods.uncounted(closing.id);
      expect(
        uncounted.map((row) => ({ ...row, amount: row.amount.toFixed(2) })),
      ).toEqual([{ staffId, staffName: 'Анна', amount: '9.00' }]);
      const late = await tx.staffEarning.findFirstOrThrow({
        where: { bookingId: booking.id, payrollResultId: null },
      });

      await periods.approve(closing.id, actor);

      const moved = await tx.staffEarning.findUniqueOrThrow({
        where: { id: late.id },
      });
      expect(TimeUtils.dateOnlyStr(moved.earnedOn)).toBe(today());
      expect(TimeUtils.dateOnlyStr(moved.correctsEarnedOn!)).toBe(day);
      expect(moved.changeReason).toBe(late.changeReason);
      expect(moved.amount.toFixed(2)).toBe('9.00');
      // The approved period is exactly its payslips.
      const approved = await periods.findById(closing.id);
      expect(approved.status).toBe(PayrollPeriodStatus.APPROVED);
      expect(approved.results.map((r) => r.totalAmount.toFixed(2))).toEqual([
        '15.00',
      ]);
      await expect(
        tx.staffEarning.count({
          where: {
            locationId,
            earnedOn: { gte: closing.startDate, lte: closing.endDate },
            payrollResultId: null,
          },
        }),
      ).resolves.toBe(0);
      await expect(periods.uncounted(closing.id)).resolves.toEqual([]);
    });
  });

  it('a given-up payroll event is listed, replayed automatically and its commission lands', async () => {
    await inRolledBackTransaction(async (tx) => {
      const day = `${lastMonth()}-12`;
      const { locationId, booking } = await world(tx, day);
      await period(tx, locationId, lastMonth(), PayrollPeriodStatus.APPROVED);
      const { events, failures, deadLetters, subscriber } = services(tx);
      // The visit was completed, the payroll sync failed on every attempt.
      const eventId = await inTransaction(tx, () =>
        new DomainEventPublisher({} as never, testDb(db)).publish(
          BookingCompleted,
          {
            locationId,
            actor,
            data: {
              bookingId: booking.id,
              after: {
                status: BookingStatus.COMPLETED,
                startAt: booking.startAt.toISOString(),
                endAt: booking.endAt.toISOString(),
                staffIds: [],
                serviceIds: [],
                groupSessionId: null,
                partySize: 1,
                servicesTotal: '0.00',
              },
            },
          },
        ),
      );
      const row = await tx.domainEvent.findUniqueOrThrow({
        where: { id: eventId },
      });
      await jobQueue.boss.send(deadLetterQueueOf(queue), toMessage(row));

      await expect(failures.list(locationId)).resolves.toEqual([
        {
          kind: PayrollSyncFailureKind.VISIT,
          sourceId: booking.id,
          date: day,
          staffNames: ['Анна'],
        },
      ]);

      await expect(deadLetters.replayAll()).resolves.toBe(1);
      await expect(events.failed(queue, locationId)).resolves.toEqual([]);
      // The worker takes the job again.
      const [job] =
        await jobQueue.boss.fetch<
          DomainEventMessage<PayrollNoteData & { bookingId: string }>
        >(queue);
      expect(job.data.id).toBe(eventId);
      await subscriber.onBooking(job.data);
      await jobQueue.boss.complete(queue, job.id);

      const earned = await tx.staffEarning.findMany({
        where: { bookingId: booking.id },
      });
      expect(
        earned.map((r) => ({
          amount: r.amount.toFixed(2),
          earnedOn: TimeUtils.dateOnlyStr(r.earnedOn),
          correctsEarnedOn: r.correctsEarnedOn
            ? TimeUtils.dateOnlyStr(r.correctsEarnedOn)
            : null,
        })),
      ).toEqual([
        // Its month is approved: the commission goes to today, the visit day kept.
        {
          amount: '15.00',
          earnedOn: TimeUtils.zonedDateStr(row.occurredAt, TIMEZONE),
          correctsEarnedOn: day,
        },
      ]);
    });
  });
});

function nextMonth(month: string): string {
  const [year, number] = month.split('-').map(Number);
  return number === 12
    ? `${year + 1}-01`
    : `${year}-${String(number + 1).padStart(2, '0')}`;
}

function previousMonth(month: string): string {
  const [year, number] = month.split('-').map(Number);
  return number === 1
    ? `${year - 1}-12`
    : `${year}-${String(number - 1).padStart(2, '0')}`;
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
    data: { bookingId } as PayrollNoteData,
  };
}
