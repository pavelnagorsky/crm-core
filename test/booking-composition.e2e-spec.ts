import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  BundlePricingMode,
  OrderItemStatus,
  OrderItemType,
  PrismaClient,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { BookingCommands } from '../src/modules/bookings/booking-commands.js';
import { BookingsFacade } from '../src/modules/bookings/bookings.facade.js';
import { ManualCreateBookingDto } from '../src/modules/bookings/dto/manual-create-booking.dto.js';
import { UpdateBookingDto } from '../src/modules/bookings/dto/update-booking.dto.js';
import { BookingStatus } from '../src/modules/bookings/enums/booking-status.enum.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * Adding and removing services of an existing booking on PostgreSQL (P2, R13):
 * - an added service follows the visit, a removed one closes the gap;
 * - a service added to a bundle visit is priced on its own, the bundle keeps its price;
 * - removing a service of the bundle breaks it into regular prices;
 * - a completed visit keeps its sale in step: added services are sold, removed ones reversed;
 * - an added service and a new booking racing for one slot give one winner.
 * The spec makes its own brand and removes it in afterAll; the app runs as API only.
 */
const url = process.env.TEST_DATABASE_URL;
const TIMEZONE = 'Europe/Minsk';
const MARK = `e2e-composition-${randomUUID().slice(0, 8)}`;
const actor = { name: MARK, role: AuditActorRole.OWNER };

interface World {
  locationId: string;
  cut: string;
  color: string;
  wash: string;
  bundleId: string;
  anna: string;
  date: string;
  past: string;
}

describe.skipIf(!url)('Booking composition on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let commands: BookingCommands;
  let bookings: BookingsFacade;
  let world: World;
  let phones = 0;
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
    commands = app.get(BookingCommands);
    bookings = app.get(BookingsFacade);
  }, 300_000);

  afterAll(async () => {
    for (const brand of await db.brand.findMany({ where: { name: MARK } }))
      await cleanup(brand.id);
    await app?.close();
    await db.$disconnect();
    vi.restoreAllMocks();
    if (appRole === undefined) delete process.env.APP_ROLE;
    else process.env.APP_ROLE = appRole;
  });

  async function seed(): Promise<World> {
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
    const service = (title: string, price: number, durationMinutes: number) =>
      db.service.create({
        data: {
          performerKind: 'PERSON',
          locationId: location.id,
          title,
          price,
          durationMinutes,
        },
      });
    const cut = await service('cut', 40, 60);
    const color = await service('color', 60, 60);
    const wash = await service('wash', 15, 30);
    const bundle = await db.serviceBundle.create({
      data: {
        locationId: location.id,
        title: 'cut + color',
        pricingMode: BundlePricingMode.FIXED,
        fixedPrice: 80,
        items: {
          create: [
            { serviceId: cut.id, sortOrder: 0 },
            { serviceId: color.id, sortOrder: 1 },
          ],
        },
      },
    });
    const anna = await db.staff.create({
      data: { kind: 'PERSON', locationId: location.id, name: 'Анна' },
    });
    await db.staffService.createMany({
      data: [cut, color, wash].map((item) => ({
        kind: 'PERSON',
        staffId: anna.id,
        serviceId: item.id,
      })),
    });
    await db.staffShift.create({
      data: {
        staffId: anna.id,
        date: new Date(`${date}T00:00:00.000Z`),
        startTime: new Date('1970-01-01T09:00:00.000Z'),
        endTime: new Date('1970-01-01T21:00:00.000Z'),
      },
    });
    return {
      locationId: location.id,
      cut: cut.id,
      color: color.id,
      wash: wash.id,
      bundleId: bundle.id,
      anna: anna.id,
      date,
      past: TimeUtils.addDaysStr(today, -2),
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
        await tx.payment.deleteMany({ where: { order: { locationId } } });
        await tx.paymentOperation.deleteMany({
          where: { order: { locationId } },
        });
        await tx.orderOperation.deleteMany({
          where: { order: { locationId } },
        });
        await tx.booking.deleteMany({ where: { locationId } });
        await tx.order.deleteMany({ where: { locationId } });
        await tx.client.deleteMany({ where: { brandId } });
        await tx.serviceBundle.deleteMany({ where: { locationId } });
        await tx.location.deleteMany({ where: { brandId } });
        await tx.brand.delete({ where: { id: brandId } });
      },
      { timeout: 60_000 },
    );
  }

  function manual(
    time: string,
    extra: Partial<ManualCreateBookingDto> = {},
  ): ManualCreateBookingDto {
    return {
      serviceIds: [world.cut],
      staffId: world.anna,
      startAt: `${world.date}T${time}:00`,
      firstName: 'Клиент',
      phone: `+3752900${String(52_000 + phones++).padStart(5, '0')}`,
      ...extra,
    } as ManualCreateBookingDto;
  }

  const create = (dto: ManualCreateBookingDto) =>
    commands.createManual(world.locationId, dto, actor);

  async function edit(bookingId: string, dto: UpdateBookingDto) {
    const old = await bookings.findByIdInLocation(world.locationId, bookingId);
    return bookings.update(old, actor, dto);
  }

  const local = (value: Date) =>
    TimeUtils.zonedDateTimeStr(value, TIMEZONE).slice(11, 16);

  it('adds a service after the visit and removes it again', async () => {
    const booking = await create(manual('09:00'));
    const added = await edit(booking.id, {
      addItems: [{ serviceId: world.wash }],
      expectedTotal: '55.00',
    });
    expect(
      added.items.map((item) => [item.serviceId, local(item.startAt)]),
    ).toEqual([
      [world.cut, '09:00'],
      [world.wash, '10:00'],
    ]);
    expect(added.endAt.getTime() - added.startAt.getTime()).toBe(90 * 60_000);
    expect(added.items[1].chargedPrice.toFixed(2)).toBe('15.00');

    const removed = await edit(booking.id, {
      removeItemIds: [added.items[0].id],
      expectedTotal: '15.00',
    });
    expect(
      removed.items.map((item) => [item.serviceId, local(item.startAt)]),
    ).toEqual([[world.wash, '09:00']]);
  });

  it('refuses a higher total than the one shown and an empty visit', async () => {
    const booking = await create(manual('12:00'));
    await expect(
      edit(booking.id, {
        addItems: [{ serviceId: world.wash }],
        expectedTotal: '40.00',
      }),
    ).rejects.toMatchObject({ errorCode: 'PRICE_CHANGED' });
    await expect(
      edit(booking.id, {
        removeItemIds: [booking.items[0].id],
        expectedTotal: '0.00',
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_ITEMS_REQUIRED' });
  });

  it('counts a custom price typed on a kept service in the same edit', async () => {
    const booking = await create(manual('19:00'));
    const added = await edit(booking.id, {
      items: [{ id: booking.items[0].id, customPrice: '30.00' }],
      addItems: [{ serviceId: world.wash }],
      expectedTotal: '45.00',
    });
    expect(
      added.items.map((item) =>
        (item.customPrice ?? item.chargedPrice).toFixed(2),
      ),
    ).toEqual(['30.00', '15.00']);
  });

  it('keeps the bundle and its price when a service is added to it', async () => {
    const booking = await create(
      manual('13:00', { serviceIds: undefined, bundleId: world.bundleId }),
    );
    const bundleTotal = booking.items.reduce(
      (sum, item) => sum + Number(item.chargedPrice),
      0,
    );
    expect(bundleTotal).toBe(80);
    const added = await edit(booking.id, {
      addItems: [{ serviceId: world.wash }],
      expectedTotal: '95.00',
    });
    expect(added.bundleId).toBe(world.bundleId);
    expect(
      added.items.map((item) => [item.serviceId, item.outsideBundle]),
    ).toEqual([
      [world.cut, false],
      [world.color, false],
      [world.wash, true],
    ]);
    expect(added.items.map((item) => item.chargedPrice.toFixed(2))).toEqual(
      booking.items.map((item) => item.chargedPrice.toFixed(2)).concat('15.00'),
    );

    // Removing a service of the bundle breaks it: the rest go by regular prices.
    const broken = await edit(booking.id, {
      removeItemIds: [added.items[1].id],
      expectedTotal: '55.00',
    });
    expect(broken.bundleId).toBeNull();
    expect(
      broken.items.map((item) => [
        item.serviceId,
        item.outsideBundle,
        item.chargedPrice.toFixed(2),
      ]),
    ).toEqual([
      [world.cut, false, '40.00'],
      [world.wash, false, '15.00'],
    ]);
  });

  it('keeps the sale of a completed visit in step with its services', async () => {
    const booking = await create(
      manual('10:00', {
        startAt: `${world.past}T10:00:00`,
        isCustomTime: true,
        endAt: `${world.past}T11:00:00`,
        status: BookingStatus.COMPLETED,
      }),
    );
    const sold = async () =>
      (
        await db.orderItem.findMany({
          where: {
            order: { bookingId: booking.id },
            type: OrderItemType.SERVICE,
            status: OrderItemStatus.CONFIRMED,
          },
        })
      ).map((item) => item.catalogItemId);

    const added = await edit(booking.id, {
      addItems: [{ serviceId: world.wash }],
      expectedTotal: '55.00',
    });
    expect((await sold()).sort()).toEqual([world.cut, world.wash].sort());

    await edit(booking.id, {
      removeItemIds: [added.items[0].id],
      expectedTotal: '15.00',
    });
    expect(await sold()).toEqual([world.wash]);
  });

  it('gives one winner when an added service and a new booking race for a slot', async () => {
    const booking = await create(manual('15:00'));
    const results = await Promise.allSettled([
      edit(booking.id, {
        addItems: [{ serviceId: world.wash }],
        expectedTotal: '55.00',
      }),
      create(manual('16:00', { serviceIds: [world.wash] })),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
  });

  it('refuses to change the services of a cancelled visit', async () => {
    const booking = await create(manual('18:00'));
    await db.booking.update({
      where: { id: booking.id },
      data: { status: BookingStatus.CANCELLED },
    });
    await expect(
      edit(booking.id, {
        addItems: [{ serviceId: world.wash }],
        expectedTotal: '55.00',
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_COMPOSITION_LOCKED' });
  });
});
