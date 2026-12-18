import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { CancelledBy, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { BookingCommands } from '../src/modules/bookings/booking-commands.js';
import { BookingsFacade } from '../src/modules/bookings/bookings.facade.js';
import { BookingLifecycleService } from '../src/modules/bookings/services/write/booking-lifecycle.service.js';
import { BookingChannel } from '../src/modules/bookings/enums/booking-channel.enum.js';
import { BookingStatus } from '../src/modules/bookings/enums/booking-status.enum.js';
import { TrafficSource } from '../src/modules/booking-traffic/enums/traffic-source.enum.js';
import { CalendarFacade } from '../src/modules/calendar/calendar.facade.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * Visits hold time through their booking items (docs/refactoring-plan.md, Ф8, В5 = b), not
 * through calendar copies. Against a real PostgreSQL:
 * - online bookings sent at once into one slot give exactly one booking (the staff-day lock
 *   and the re-check under it);
 * - cancel, restore, reschedule and delete free and take the slot in the public list, the
 *   manual list and the list of days.
 * The spec makes its own brand and removes it in afterAll; the app runs as API only.
 */
const url = process.env.TEST_DATABASE_URL;
const TIMEZONE = 'Europe/Minsk';
const MARK = `e2e-availability-${randomUUID().slice(0, 8)}`;
const actor = { name: MARK, role: AuditActorRole.OWNER };
const PARALLEL = 6;
const GUESTS = PARALLEL + 4;
const phoneOf = (index: number) =>
  `+3752900${String(31_000 + index).padStart(5, '0')}`;
const PHONES = Array.from({ length: GUESTS }, (_, index) => phoneOf(index));

interface World {
  brandId: string;
  locationId: string;
  serviceId: string;
  staffId: string;
  date: string;
}

describe.skipIf(!url)('Availability by booking items on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let world: World;
  const appRole = process.env.APP_ROLE;

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    world = await seed();
    const { AppModule } = await import('../src/app.module.js');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  }, 300_000);

  afterAll(async () => {
    for (const brand of await db.brand.findMany({ where: { name: MARK } }))
      await cleanup(brand.id);
    await db.verifiedPhone.deleteMany({ where: { phone: { in: PHONES } } });
    await app?.close();
    await db.$disconnect();
    vi.restoreAllMocks();
    if (appRole === undefined) delete process.env.APP_ROLE;
    else process.env.APP_ROLE = appRole;
  });

  async function seed(): Promise<World> {
    // Guests whose phones were confirmed before: online booking takes them without a code.
    await db.verifiedPhone.createMany({
      data: PHONES.map((phone) => ({
        phone,
        verifiedAt: new Date(),
        lastUsedAt: new Date(),
      })),
      skipDuplicates: true,
    });
    const today = TimeUtils.zonedDateStr(new Date(), TIMEZONE);
    const date = TimeUtils.addDaysStr(today, 5);
    const brand = await db.brand.create({ data: { name: MARK } });
    const location = await db.location.create({
      data: {
        brandId: brand.id,
        name: MARK,
        countryCode: 'BY',
        currency: 'BYN',
        timezone: TIMEZONE,
        isBookingConfirmationRequired: false,
        advanceBookingWindowDays: 30,
        slotIntervalMinutes: 30,
      },
    });
    const service = await db.service.create({
      data: {
        performerKind: 'PERSON',
        locationId: location.id,
        title: 'haircut',
        price: 40,
        durationMinutes: 60,
      },
    });
    const staff = await db.staff.create({
      data: { kind: 'PERSON', locationId: location.id, name: 'Анна' },
    });
    await db.staffService.create({
      data: { kind: 'PERSON', staffId: staff.id, serviceId: service.id },
    });
    await db.staffShift.create({
      data: {
        staffId: staff.id,
        date: new Date(`${date}T00:00:00.000Z`),
        startTime: new Date('1970-01-01T10:00:00.000Z'),
        endTime: new Date('1970-01-01T13:00:00.000Z'),
      },
    });
    return {
      brandId: brand.id,
      locationId: location.id,
      serviceId: service.id,
      staffId: staff.id,
      date,
    };
  }

  async function cleanup(brandId: string): Promise<void> {
    await db.$transaction(
      async (tx) => {
        const location = await tx.location.findFirst({ where: { brandId } });
        const locationId = location?.id ?? '';
        await tx.domainEvent.deleteMany({ where: { brandId } });
        await tx.auditLog.deleteMany({ where: { brandId } });
        await tx.staffEarning.deleteMany({ where: { locationId } });
        await tx.booking.deleteMany({ where: { locationId } });
        await tx.order.deleteMany({ where: { locationId } });
        await tx.client.deleteMany({ where: { brandId } });
        await tx.location.deleteMany({ where: { brandId } });
        await tx.brand.delete({ where: { id: brandId } });
      },
      { timeout: 60_000 },
    );
  }

  function book(index: number, time: string) {
    return app.get(BookingCommands).createPublic(
      world.locationId,
      {
        serviceIds: [world.serviceId],
        staffId: world.staffId,
        startAt: `${world.date}T${time}:00`,
        firstName: `Гость ${index}`,
        phone: phoneOf(index),
        expectedTotal: '40.00',
        idempotencyKey: randomUUID(),
      } as never,
      {
        channel: BookingChannel.PUBLIC_PAGE,
        bookingPageId: null,
        bookingWidgetId: null,
      },
      { source: TrafficSource.DIRECT, detail: null, touch: null },
      { ip: `10.0.${index}.1` },
    );
  }

  /** Free starts of the day: public list, manual list and the list of days agree. */
  async function freeStarts(): Promise<string[]> {
    const calendar = app.get(CalendarFacade);
    const selection = { serviceIds: [world.serviceId] };
    const [offers, manual, days] = await Promise.all([
      calendar.getPublicSlotOffers(world.locationId, selection, {
        from: world.date,
        to: world.date,
      }),
      calendar.getManualAvailableSlots(world.locationId, {
        ...selection,
        from: world.date,
        to: world.date,
      } as never),
      calendar.getPublicAvailableDays(world.locationId, selection),
    ]);
    const publicStarts = offers.days[0]?.slots.map((slot) => slot.time) ?? [];
    expect(manual[0]?.slots.map((slot) => slot.time) ?? []).toEqual(
      publicStarts,
    );
    expect(days.includes(world.date)).toBe(publicStarts.length > 0);
    return publicStarts;
  }

  const ALL = ['10:00', '10:30', '11:00', '11:30', '12:00'];

  it('books one slot once when guests send at the same time', async () => {
    expect(await freeStarts()).toEqual(ALL);
    const results = await Promise.allSettled(
      Array.from({ length: PARALLEL }, (_, index) => book(index, '10:00')),
    );
    const booked = results.filter((result) => result.status === 'fulfilled');
    const refused = results.flatMap((result) =>
      result.status === 'rejected'
        ? [(result.reason as { errorCode?: string }).errorCode]
        : [],
    );
    expect(booked).toHaveLength(1);
    expect(refused).toEqual(
      Array(PARALLEL - 1).fill('BOOKING_SLOT_UNAVAILABLE'),
    );
    expect(
      await db.booking.count({ where: { locationId: world.locationId } }),
    ).toBe(1);
    expect(await freeStarts()).toEqual(['11:00', '11:30', '12:00']);
  }, 120_000);

  it('frees and takes the slot on cancel, restore, reschedule and delete', async () => {
    const bookings = app.get(BookingsFacade);
    const row = await db.booking.findFirstOrThrow({
      where: { locationId: world.locationId },
    });
    const current = () => bookings.findById(row.id);

    await bookings.cancel(await current(), actor, CancelledBy.STAFF, {});
    expect(await freeStarts()).toEqual(ALL);

    await app
      .get(BookingLifecycleService)
      .updateStatus(await current(), actor, {
        status: BookingStatus.CONFIRMED,
      });
    expect(await freeStarts()).toEqual(['11:00', '11:30', '12:00']);
    // Restored, the time is taken again: a new guest cannot book it.
    // The preparation already finds nobody free; the re-check under the lock would refuse too.
    await expect(book(PARALLEL + 1, '10:30')).rejects.toMatchObject({
      errorCode: 'BOOKING_NO_STAFF_AVAILABLE',
    });

    await bookings.update(await current(), actor, {
      startAt: `${world.date}T12:00:00`,
    } as never);
    expect(await freeStarts()).toEqual(['10:00', '10:30', '11:00']);

    await bookings.delete(await current(), actor);
    expect(await freeStarts()).toEqual(ALL);
  }, 120_000);

  it('does not restore a cancelled visit over a visit that took its time', async () => {
    const bookings = app.get(BookingsFacade);
    const first = await book(PARALLEL + 2, '10:00');
    // The booking the creation returned is older than its own events: read it again, as a request does.
    await bookings.cancel(
      await bookings.findById(first.id),
      actor,
      CancelledBy.STAFF,
      {},
    );
    await book(PARALLEL + 3, '10:00');
    await expect(
      app
        .get(BookingLifecycleService)
        .updateStatus(await bookings.findById(first.id), actor, {
          status: BookingStatus.CONFIRMED,
        }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_SLOT_UNAVAILABLE' });
  }, 120_000);

  it('links a client by a new phone only when the edit commits', async () => {
    const bookings = app.get(BookingsFacade);
    const row = await db.booking.findFirstOrThrow({
      where: {
        locationId: world.locationId,
        clientPhone: phoneOf(PARALLEL + 3),
      },
    });
    const phone = phoneOf(GUESTS);
    const dto = { linkClientByPhone: true, firstName: 'Новый', phone };
    const clients = () =>
      db.client.findMany({ where: { brandId: world.brandId, phone } });
    // Changed by someone else after it was read: the edit fails under the booking lock.
    const stale = await bookings.findById(row.id);
    await db.booking.update({
      where: { id: row.id },
      // A real write publishes an event, which raises the version.
      data: { internalNotes: 'changed meanwhile', version: { increment: 1 } },
    });
    await expect(
      bookings.update(stale, actor, dto as never),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_CONCURRENT_UPDATE' });
    expect(await clients()).toEqual([]);

    const updated = await bookings.update(
      await bookings.findById(row.id),
      actor,
      dto as never,
    );
    const [client] = await clients();
    expect(updated.clientId).toBe(client.id);
    expect(updated.clientPhone).toBe(phone);
  }, 120_000);
});
