import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  EarningChangeReason,
  GroupSessionStatus,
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
import { BookingReadService } from '../src/modules/bookings/services/read/booking-read.service.js';
import { DomainEventMessage } from '../src/modules/domain-events/interfaces/domain-event-message.interface.js';
import { GroupSessionsFacade } from '../src/modules/group-sessions/group-sessions.facade.js';
import { StaffCompensationService } from '../src/modules/payroll/compensation/services/staff-compensation.service.js';
import { CommissionTargetCalculator } from '../src/modules/payroll/earnings/calculators/commission-target.calculator.js';
import { EarningCalculator } from '../src/modules/payroll/earnings/calculators/earning.calculator.js';
import { StaffEarningSyncService } from '../src/modules/payroll/earnings/services/staff-earning-sync.service.js';
import { StaffEarningWriterService } from '../src/modules/payroll/earnings/services/staff-earning-writer.service.js';
import { PayrollFacade } from '../src/modules/payroll/payroll.facade.js';
import { EarningPlacementPolicy } from '../src/modules/payroll/periods/services/earning-placement.policy.js';
import { PayrollNoteData } from '../src/modules/payroll-sync/interfaces/payroll-note-data.interface.js';
import { PayrollSourceSyncService } from '../src/modules/payroll-sync/services/payroll-source-sync.service.js';

/**
 * Rates of the trainer for a group session on PostgreSQL (docs/companies-groups-tech.md, 7.3):
 * 40,00 for the session and 5,00 for every person who came. Each test makes its own brand in one
 * transaction rolled back at the end.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');

describe.skipIf(!url)('Pay for a group session on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  /** A session of Anna with bookings of these sizes, all confirmed; Olga has a pay scheme too. */
  async function seed(tx: Prisma.TransactionClient, sizes: number[]) {
    const brand = await tx.brand.create({ data: { name: 'e2e-pay' } });
    const location = await tx.location.create({
      data: {
        brandId: brand.id,
        name: 'e2e-pay',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
        features: ['PEOPLE', 'GROUPS'],
      },
    });
    const service = await tx.service.create({
      data: {
        performerKind: 'PERSON',
        durationMode: 'FIXED',
        locationId: location.id,
        title: 'Йога',
        price: 25,
        durationMinutes: 60,
        kind: 'GROUP',
        groupSeats: 12,
        seatsPerBooking: 5,
      },
    });
    const [anna, olga] = await Promise.all(
      ['Анна', 'Ольга'].map((name) =>
        tx.staff.create({
          data: { kind: 'PERSON', locationId: location.id, name },
        }),
      ),
    );
    for (const staff of [anna, olga])
      await tx.staffCompensationPlan.create({
        data: {
          locationId: location.id,
          staffId: staff.id,
          effectiveFrom: new Date('2026-01-01'),
          groupSessionRate: 40,
          groupAttendeeRate: 5,
        },
      });
    const startAt = new Date('2026-12-17T16:00:00.000Z');
    const endAt = new Date('2026-12-17T17:00:00.000Z');
    const session = await tx.groupSession.create({
      data: {
        locationId: location.id,
        serviceId: service.id,
        staffId: anna.id,
        startAt,
        endAt,
        seats: 12,
      },
    });
    const bookings: string[] = [];
    for (const [index, partySize] of sizes.entries()) {
      const { id } = await tx.booking.create({
        data: {
          number: index + 1,
          locationId: location.id,
          channel: BookingChannel.MANUAL,
          clientFirstName: 'Гость',
          clientLastName: '',
          startAt,
          endAt,
          status: BookingStatus.CONFIRMED,
          partySize,
          groupSessionId: session.id,
        },
      });
      bookings.push(id);
    }
    return { location, anna, olga, session, bookings };
  }

  function wire(tx: Prisma.TransactionClient) {
    // A property of its own: an assignment would go through the proxy to the shared client.
    const inTest = Object.create(tx, {
      $transaction: {
        value: (run: (client: Prisma.TransactionClient) => unknown) => run(tx),
        // `testDb` puts its own one over it.
        configurable: true,
      },
    }) as Prisma.TransactionClient;
    const compensation = new StaffCompensationService(
      testDb(inTest),
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const placement = new EarningPlacementPolicy(testDb(db));
    const payroll = new PayrollFacade(
      new StaffEarningSyncService(
        compensation,
        new CommissionTargetCalculator(new EarningCalculator()),
        placement,
        new StaffEarningWriterService(testDb(inTest)),
        testDb(db),
      ),
      {} as never,
      placement,
      compensation,
      {} as never,
    );
    const reads: Pick<
      BookingReadService,
      'findIncludingDeleted' | 'sessionAttendance'
    > = new BookingReadService(testDb(inTest));
    return new PayrollSourceSyncService(
      testDb(inTest),
      reads as never,
      { soldLines: async () => null } as never,
      {} as never,
      {
        getLocalesByIds: async (ids: string[]) =>
          new Map(
            ids.map((id) => [
              id,
              { timezone: 'Europe/Minsk', currency: 'BYN' },
            ]),
          ),
      } as never,
      payroll,
      {} as never,
      new GroupSessionsFacade(testDb(inTest), {} as never, {} as never),
    );
  }

  const event = (): DomainEventMessage<PayrollNoteData> => ({
    id: randomUUID(),
    type: 'booking.completed',
    version: 2,
    occurredAt: '2026-12-17T17:05:00.000Z',
    brandId: null,
    locationId: null,
    actor: { name: 'Ольга', role: AuditActorRole.OWNER },
    subject: null,
    data: {},
  });

  const inRollback = async (
    run: (tx: Prisma.TransactionClient) => Promise<void>,
  ) => {
    await db
      .$transaction(
        async (tx) => {
          await run(tx);
          throw ROLLBACK;
        },
        { timeout: 60_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });
  };

  const complete = (tx: Prisma.TransactionClient, ids: string[]) =>
    tx.booking.updateMany({
      where: { id: { in: ids } },
      data: { status: BookingStatus.COMPLETED },
    });

  const sumOf = async (tx: Prisma.TransactionClient, staffId: string) => {
    const { _sum } = await tx.staffEarning.aggregate({
      where: { staffId },
      _sum: { amount: true },
    });
    return _sum.amount?.toFixed(2) ?? null;
  };

  it('7 people came: 40,00 for the session and 7 x 5,00 in two rows', async () => {
    await inRollback(async (tx) => {
      const { anna, session, bookings } = await seed(tx, [2, 1, 4, 1]);
      // The last one did not come.
      await complete(tx, bookings.slice(0, 3));
      const sync = wire(tx);

      await sync.syncGroupSession(session.id, event());
      await sync.syncGroupSession(session.id, event());

      const rows = await tx.staffEarning.findMany({
        where: { groupSessionId: session.id },
        orderBy: { amount: 'desc' },
      });
      expect(
        rows.map((row) => ({
          type: row.type,
          staffId: row.staffId,
          amount: row.amount.toFixed(2),
          rate: row.rateAmount?.toFixed(2),
          quantity: row.quantity?.toNumber(),
          description: row.description,
          changeReason: row.changeReason,
        })),
      ).toEqual([
        {
          type: StaffEarningType.GROUP_SESSION_RATE,
          staffId: anna.id,
          amount: '40.00',
          rate: '40.00',
          quantity: 1,
          description: 'Йога',
          changeReason: null,
        },
        {
          type: StaffEarningType.GROUP_ATTENDEE_RATE,
          staffId: anna.id,
          amount: '35.00',
          rate: '5.00',
          quantity: 7,
          description: 'Йога',
          changeReason: null,
        },
      ]);
    });
  });

  it('nobody came: no rows', async () => {
    await inRollback(async (tx) => {
      const { session, location } = await seed(tx, [1, 1, 1, 1, 1]);
      await tx.booking.updateMany({
        where: { groupSessionId: session.id },
        data: { status: BookingStatus.NO_SHOW },
      });
      await wire(tx).syncGroupSession(session.id, event());
      expect(
        await tx.staffEarning.count({ where: { locationId: location.id } }),
      ).toBe(0);
    });
  });

  it('a late no-show, another trainer and a cancellation leave what the last state earns', async () => {
    await inRollback(async (tx) => {
      const { anna, olga, session, bookings } = await seed(tx, [2, 1]);
      const sync = wire(tx);
      await complete(tx, bookings);
      await sync.syncGroupSession(session.id, event());
      expect(await sumOf(tx, anna.id)).toBe('55.00');

      await tx.booking.update({
        where: { id: bookings[1] },
        data: { status: BookingStatus.NO_SHOW },
      });
      await sync.syncGroupSession(session.id, event());
      expect(await sumOf(tx, anna.id)).toBe('50.00');

      await tx.groupSession.update({
        where: { id: session.id },
        data: { staffId: olga.id },
      });
      await sync.syncGroupSession(session.id, event());
      expect(await sumOf(tx, anna.id)).toBe('0.00');
      expect(await sumOf(tx, olga.id)).toBe('50.00');
      expect(
        await tx.staffEarning.count({
          where: {
            staffId: anna.id,
            changeReason: EarningChangeReason.GROUP_SESSION_CHANGED,
          },
        }),
      ).toBe(3);

      await tx.groupSession.update({
        where: { id: session.id },
        data: { status: GroupSessionStatus.CANCELLED },
      });
      await sync.syncGroupSession(session.id, event());
      expect(await sumOf(tx, olga.id)).toBe('0.00');
    });
  });

  it('the preview counts a participant as the action would leave it', async () => {
    await inRollback(async (tx) => {
      const { session, bookings } = await seed(tx, [2, 1]);
      const sync = wire(tx);
      await complete(tx, bookings);
      await sync.syncGroupSession(session.id, event());
      const stored = await tx.booking.findUniqueOrThrow({
        where: { id: bookings[0] },
        include: bookingWithItemsInclude,
      });

      const differences = await inTransaction(tx, () =>
        sync.differencesOfDraft({
          ...stored,
          status: BookingStatus.CANCELLED,
        }),
      );

      expect(
        differences.map(({ type, delta }) => [type, delta.toFixed(2)]),
      ).toEqual([[StaffEarningType.GROUP_ATTENDEE_RATE, '-10.00']]);
    });
  });
});
