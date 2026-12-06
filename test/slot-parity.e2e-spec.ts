import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { BookingStatus, PrismaClient } from '@prisma/client';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { CalendarViewFacade } from '../src/modules/calendar/api/calendar-view.facade.js';
import { CalendarFacade } from '../src/modules/calendar/calendar.facade.js';
import { PublicSlotPricingService } from '../src/modules/bookings/services/public-slot-pricing.service.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * Slot parity on the local copy of stage (refactoring plan, Ф8): the online booking slots, the
 * manual booking window, the "any staff" pick, reschedule slots, multi-service visits and
 * bundles of the busiest locations, at a fixed "now". The record is a local file
 * (`test/__snapshots__/slot-parity.local.json`, not committed): write it before a change of the
 * slot code and keep the spec green after. Without the file the run writes it.
 * SLOT_PARITY=1 turns the spec on; it reads only.
 */
const url = process.env.TEST_DATABASE_URL;
const enabled = !!url && process.env.SLOT_PARITY === '1';
const NOW = new Date('2026-12-06T07:00:00.000Z');
const LOCATIONS = 2;
const SNAPSHOT = './__snapshots__/slot-parity.local.json';

describe.skipIf(!enabled)('Slot parity on the local stage copy', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url! }),
  });
  let app: INestApplication;
  const appRole = process.env.APP_ROLE;

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { AppModule } = await import('../src/app.module.js');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  }, 300_000);

  afterAll(async () => {
    vi.useRealTimers();
    await app?.close();
    await db.$disconnect();
    vi.restoreAllMocks();
    if (appRole === undefined) delete process.env.APP_ROLE;
    else process.env.APP_ROLE = appRole;
  });

  it('gives the recorded slots', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const pricing = app.get(PublicSlotPricingService);
    const calendar = app.get(CalendarFacade);
    const view = app.get(CalendarViewFacade);
    const record: Record<string, unknown> = {};
    const settle = async (key: string, run: () => Promise<unknown>) => {
      try {
        record[key] = await run();
      } catch (error) {
        record[key] = {
          error:
            (error as { response?: { code?: string } }).response?.code ??
            (error as Error).message,
        };
      }
    };

    const busiest = await db.booking.groupBy({
      by: ['locationId'],
      _count: { _all: true },
      orderBy: [{ _count: { id: 'desc' } }, { locationId: 'asc' }],
      take: LOCATIONS,
    });
    for (const { locationId } of busiest) {
      const location = await db.location.findUniqueOrThrow({
        where: { id: locationId },
      });
      const today = TimeUtils.zonedDateStr(NOW, location.timezone);
      const windowEnd = TimeUtils.addDaysStr(
        today,
        location.advanceBookingWindowDays - 1,
      );
      const services = await db.service.findMany({
        where: { locationId, status: 'ACTIVE', staffServices: { some: {} } },
        orderBy: { id: 'asc' },
        select: { id: true, staffServices: { select: { staffId: true } } },
      });
      const bundles = await db.serviceBundle.findMany({
        where: { locationId, status: 'ACTIVE' },
        orderBy: { id: 'asc' },
        select: { id: true },
      });
      const selections: { key: string; dto: Record<string, unknown> }[] = [
        ...services.map((service) => ({
          key: `service:${service.id}`,
          dto: { serviceIds: [service.id] },
        })),
        ...services.slice(0, 3).flatMap((service) =>
          service.staffServices.map(({ staffId }) => ({
            key: `service:${service.id}:staff:${staffId}`,
            dto: { serviceIds: [service.id], staffId },
          })),
        ),
        ...services.slice(0, 4).flatMap((service, index) =>
          services.slice(index + 1, index + 3).map((next) => ({
            key: `services:${service.id}+${next.id}`,
            dto: { serviceIds: [service.id, next.id] },
          })),
        ),
        ...bundles.map((bundle) => ({
          key: `bundle:${bundle.id}`,
          dto: { bundleId: bundle.id },
        })),
      ];

      // Public slots, priced, with the staff the booking would get; read in pages of up to 31
      // days and kept to each page (before Ф8 every call answered the whole window).
      for (const selection of selections) {
        await settle(`${locationId}:public:${selection.key}`, async () => {
          const days: unknown[] = [];
          for (
            let from = today;
            from <= windowEnd;
            from = TimeUtils.addDaysStr(from, 31)
          ) {
            const last = TimeUtils.addDaysStr(from, 30);
            const to = last < windowEnd ? last : windowEnd;
            const page = await pricing.getSlots(locationId, {
              ...selection.dto,
              from,
              to,
            } as never);
            days.push(
              ...page.filter((day) => day.date >= from && day.date <= to),
            );
          }
          return days;
        });
      }
      const manualTo = TimeUtils.addDaysStr(today, 20);
      for (const selection of [...selections, { key: 'start-only', dto: {} }]) {
        await settle(`${locationId}:manual:${selection.key}`, () =>
          view.getManualAvailableSlots(locationId, {
            ...selection.dto,
            from: today,
            to: manualTo,
          } as never),
        );
      }

      // Reschedule: the guest's move and the staff move of every future visit.
      const future = await db.booking.findMany({
        where: {
          locationId,
          deletedAt: null,
          startAt: { gte: NOW },
          status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
        orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
        take: 20,
      });
      for (const booking of future) {
        await settle(`${locationId}:reschedule:${booking.id}`, () =>
          pricing.getRescheduleSlots(booking as never, today, manualTo),
        );
        await settle(`${locationId}:manual-reschedule:${booking.id}`, () =>
          view.getManualAvailableSlots(locationId, {
            bookingId: booking.id,
            from: today,
            to: manualTo,
          } as never),
        );
        // Who is free at the visit's own time (taken by the visit itself) and an hour later.
        for (const shiftMs of [0, 3_600_000]) {
          for (const item of booking.items) {
            const startAt = new Date(item.startAt.getTime() + shiftMs);
            const endAt = new Date(item.endAt.getTime() + shiftMs);
            const staff = await db.staffService.findMany({
              where: { serviceId: item.serviceId },
              orderBy: { staffId: 'asc' },
              select: { staffId: true },
            });
            await settle(`${locationId}:free:${item.id}:${shiftMs}`, () =>
              calendar.filterAvailableStaff(
                locationId,
                staff.map((row) => ({ id: row.staffId })),
                TimeUtils.zonedDateStr(startAt, location.timezone),
                startAt,
                endAt,
                location.timezone,
              ),
            );
          }
          const moved = new Date(booking.startAt.getTime() + shiftMs);
          const local = `${TimeUtils.zonedDateStr(moved, location.timezone)}T${TimeUtils.minutesToHHmm(
            TimeUtils.dateToMinutes(moved, location.timezone),
          )}`;
          await settle(`${locationId}:check:${booking.id}:${shiftMs}`, () =>
            calendar.checkManualSlot(locationId, {
              serviceIds: booking.items.map((item) => item.serviceId),
              startAt: `${local}:00`,
            } as never),
          );
          await settle(
            `${locationId}:check-staff:${booking.id}:${shiftMs}`,
            () =>
              calendar.checkManualSlot(locationId, {
                serviceIds: [booking.items[0].serviceId],
                staffId: booking.items[0].staffId,
                startAt: `${local}:00`,
              } as never),
          );
        }
      }
    }

    vi.useRealTimers();
    const target = resolve(__dirname, SNAPSHOT);
    if (!existsSync(target)) console.info(`slot parity: writing ${target}`);
    await expect(JSON.stringify(record, null, 2)).toMatchFileSnapshot(SNAPSHOT);
  }, 600_000);
});
