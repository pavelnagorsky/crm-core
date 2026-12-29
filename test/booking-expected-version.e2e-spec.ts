import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { BookingEventsService } from '../src/modules/bookings/services/booking-events.service.js';
import { BookingWriteLockService } from '../src/modules/bookings/services/booking-write-lock.service.js';
import { DomainEventPublisher } from '../src/modules/domain-events/services/domain-event-publisher.service.js';

/**
 * The version of a booking against a real PostgreSQL (docs/client-notice-state-plan.md, parts 1.2
 * and 1.2.1): every published booking event raises it and carries it, and a write that expects an
 * older one is refused. Needs a migrated database in TEST_DATABASE_URL; rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const owner = { name: 'Ольга', role: AuditActorRole.OWNER };

describe.skipIf(!url)('Booking version', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  afterAll(() => db.$disconnect());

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

  async function bookingIn(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({ data: { name: 'version e2e' } });
    const location = await tx.location.create({
      data: {
        brandId: brand.id,
        name: 'here',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      },
    });
    return tx.booking.create({
      data: {
        number: Math.floor(Math.random() * 1000000000) + 1,
        locationId: location.id,
        startAt: new Date('2030-01-20T10:00:00Z'),
        endAt: new Date('2030-01-20T11:00:00Z'),
        status: BookingStatus.CONFIRMED,
        channel: BookingChannel.MANUAL,
        clientFirstName: 'Мария',
        clientLastName: 'Тест',
      },
      include: { items: true },
    });
  }

  it('each event raises the version and carries it with the booking after the action', async () => {
    await inRolledBackTransaction(async (tx) => {
      const booking = await bookingIn(tx);
      const events = new BookingEventsService(
        new DomainEventPublisher({} as never, testDb(db)),
        {} as never,
        testDb(db),
      );
      await inTransaction(tx, () => events.paid(booking, owner));
      await inTransaction(tx, () => events.paid(booking, owner));
      const stored = await tx.domainEvent.findMany({
        where: { subjectId: booking.id },
        orderBy: { subjectVersion: 'asc' },
      });
      expect(stored.map((event) => event.subjectVersion)).toEqual([1, 2]);
      expect(
        (await tx.booking.findUniqueOrThrow({ where: { id: booking.id } }))
          .version,
      ).toBe(2);
    });
  });

  it('a write with an older version than the stored one is refused, the current one passes', async () => {
    await inRolledBackTransaction(async (tx) => {
      const booking = await bookingIn(tx);
      const lock = new BookingWriteLockService(testDb(db));
      await inTransaction(tx, () => lock.lockUnchangedBooking(booking, 0));
      await tx.booking.update({
        where: { id: booking.id },
        data: { version: { increment: 1 } },
      });
      // The second editor still holds the version the screen showed.
      await expect(
        inTransaction(tx, () => lock.lockUnchangedBooking(booking, 0)),
      ).rejects.toMatchObject({ errorCode: 'BOOKING_CONCURRENT_UPDATE' });
      await inTransaction(tx, () => lock.lockUnchangedBooking(booking, 1));
    });
  });
});
