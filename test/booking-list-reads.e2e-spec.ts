import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import { testDb } from '../src/shared/database/transactions/testing/test-database.js';
import { BookingSummaryRequestDto } from '../src/modules/bookings/dto/booking-summary-request.dto.js';
import { BookingStatus as BookingStatusDto } from '../src/modules/bookings/enums/booking-status.enum.js';
import { BookingCalendarReadService } from '../src/modules/bookings/services/read/booking-calendar-read.service.js';
import { BookingSummaryReadService } from '../src/modules/bookings/services/read/booking-summary-read.service.js';

/**
 * The bookings list summary (B1) and the block conflicts check (C1) against a real PostgreSQL:
 * local day boundaries in the location zone and the interval query. Needs a migrated database in
 * TEST_DATABASE_URL; everything runs in one transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const HOUR = 3_600_000;
const at = (iso: string) => new Date(iso);

describe.skipIf(!url)('Bookings list reads on PostgreSQL', () => {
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

  async function world(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({ data: { name: 'list reads e2e' } });
    const location = await tx.location.create({
      data: {
        brandId: brand.id,
        name: 'here',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      },
    });
    const anna = await tx.staff.create({
      data: { kind: 'PERSON', locationId: location.id, name: 'Anna' },
    });
    const boris = await tx.staff.create({
      data: { kind: 'PERSON', locationId: location.id, name: 'Boris' },
    });
    const service = await tx.service.create({
      data: {
        performerKind: 'PERSON',
        durationMode: 'FIXED',
        locationId: location.id,
        title: 'Haircut',
        price: 40,
        durationMinutes: 60,
      },
    });
    const visit = async (
      startAt: Date,
      options: {
        status?: BookingStatus;
        price?: number;
        staff?: { id: string; name: string };
        deletedAt?: Date;
      } = {},
    ) => {
      const endAt = new Date(startAt.getTime() + HOUR);
      const who = options.staff ?? anna;
      const price = options.price ?? 40;
      const booking = await tx.booking.create({
        data: {
          number: Math.floor(Math.random() * 1_000_000_000) + 1,
          locationId: location.id,
          startAt,
          endAt,
          status: options.status ?? BookingStatus.CONFIRMED,
          channel: BookingChannel.MANUAL,
          clientFirstName: 'Maria',
          clientLastName: 'Test',
          deletedAt: options.deletedAt ?? null,
        },
      });
      await tx.bookingItem.create({
        data: {
          staffKind: 'PERSON',
          bookingId: booking.id,
          locationId: location.id,
          serviceId: service.id,
          staffId: who.id,
          staffName: who.name,
          sortOrder: 0,
          startAt,
          endAt,
          stage: 0,
          serviceTitle: 'Haircut',
          serviceDuration: 60,
          basePrice: price,
          staffPrice: price,
          listPrice: price,
          discountTotal: 0,
          chargedPrice: price,
        },
      });
      return booking;
    };
    return { location, anna, boris, visit };
  }

  const summaryService = (tx: Prisma.TransactionClient) =>
    new BookingSummaryReadService(
      testDb(tx),
      { getLocale: async () => ({ timezone: 'Europe/Minsk' }) } as never,
      {
        calculateRange: async () => ({
          result: { summary: { capacityMinutes: 0, pct: 0 } },
        }),
      } as never,
    );

  const summaryDto = (dto: Partial<BookingSummaryRequestDto>) =>
    dto as BookingSummaryRequestDto;

  it('totals visits by local days of the location zone', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { location, visit } = await world(tx);
      // 23:30 on 20 January in Minsk.
      await visit(at('2030-01-20T20:30:00Z'), { price: 40 });
      // 01:30 on 21 January in Minsk, still 20 January in UTC.
      await visit(at('2030-01-20T22:30:00Z'), { price: 25 });
      await visit(at('2030-01-20T10:00:00Z'), {
        status: BookingStatus.CANCELLED,
        price: 100,
      });
      await visit(at('2030-01-20T11:00:00Z'), {
        price: 70,
        deletedAt: at('2030-01-19T00:00:00Z'),
      });

      const summary = await summaryService(tx).summary(
        location.id,
        summaryDto({
          startDateFrom: '2030-01-20',
          startDateTo: '2030-01-20',
          days: ['2030-01-20', '2030-01-21'],
        }),
      );

      expect(summary.count).toBe(2);
      expect(summary.servicesTotal.toNumber()).toBe(40);
      expect(
        summary.days.map((day) => [
          day.date,
          day.count,
          day.servicesTotal.toNumber(),
        ]),
      ).toEqual([
        ['2030-01-20', 2, 40],
        ['2030-01-21', 0, 0],
      ]);
      expect(summary.nextDay).toBeNull();
      expect(summary.loadPercent).toBeNull();
    });
  });

  it('counts statuses without the status filter and finds the next day', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { location, visit } = await world(tx);
      await visit(at('2030-01-20T20:30:00Z'));
      await visit(at('2030-01-20T22:30:00Z'));
      await visit(at('2030-01-21T09:00:00Z'), {
        status: BookingStatus.CANCELLED,
      });

      const empty = await summaryService(tx).summary(
        location.id,
        summaryDto({ startDateFrom: '2030-01-19', startDateTo: '2030-01-19' }),
      );
      expect(empty.count).toBe(0);
      expect(empty.nextDay).toEqual({ date: '2030-01-20', count: 1 });

      const confirmed = await summaryService(tx).summary(
        location.id,
        summaryDto({
          startDateFrom: '2030-01-21',
          startDateTo: '2030-01-21',
          status: BookingStatusDto.CONFIRMED,
        }),
      );
      expect(confirmed.count).toBe(1);
      expect(
        Object.fromEntries(
          confirmed.statusCounts.map((row) => [row.status, row.count]),
        ),
      ).toEqual({ CONFIRMED: 1, CANCELLED: 1 });
    });
  });

  it('finds the visits a block covers, per staff member and for the whole location', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { location, anna, boris, visit } = await world(tx);
      const annaVisit = await visit(at('2030-02-01T08:00:00Z'));
      const borisVisit = await visit(at('2030-02-01T09:00:00Z'), {
        staff: boris,
      });
      await visit(at('2030-02-01T08:30:00Z'), {
        status: BookingStatus.CANCELLED,
      });
      // Touches the block end only: no overlap.
      await visit(at('2030-02-01T11:00:00Z'));

      const reads = new BookingCalendarReadService(
        testDb(tx),
        {} as never,
        {} as never,
        {} as never,
      );
      const block = {
        startAt: at('2030-02-01T07:00:00Z'),
        endAt: at('2030-02-01T11:00:00Z'),
      };

      const ofAnna = await reads.visitsOverlapping(location.id, [
        { staffId: anna.id, ...block },
      ]);
      expect(ofAnna.total).toBe(1);
      expect(ofAnna.items.map((item) => item.bookingId)).toEqual([
        annaVisit.id,
      ]);

      const ofLocation = await reads.visitsOverlapping(location.id, [
        { staffId: null, ...block },
      ]);
      expect(ofLocation.items.map((item) => item.bookingId)).toEqual([
        annaVisit.id,
        borisVisit.id,
      ]);
      expect(ofLocation.items[1]).toMatchObject({
        staffId: boris.id,
        staffName: 'Boris',
        clientName: 'Maria Test',
      });
    });
  });
});
