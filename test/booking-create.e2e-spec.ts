import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, ProductUnit } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { BookingCommands } from '../src/modules/bookings/booking-commands.js';
import { BookingsFacade } from '../src/modules/bookings/bookings.facade.js';
import { ManualCreateBookingDto } from '../src/modules/bookings/dto/manual-create-booking.dto.js';
import { PublicCreateBookingDto } from '../src/modules/bookings/dto/public-create-booking.dto.js';
import { BookingChannel } from '../src/modules/bookings/enums/booking-channel.enum.js';
import { BookingStatus } from '../src/modules/bookings/enums/booking-status.enum.js';
import { BookingWithItems } from '../src/modules/bookings/interfaces/booking-with-items.interface.js';
import { PreparedBookingCreate } from '../src/modules/bookings/interfaces/prepared-booking-create.interface.js';
import { BookingCreatePreparation } from '../src/modules/bookings/services/write/booking-create-preparation.service.js';
import { TrafficSource } from '../src/modules/booking-traffic/enums/traffic-source.enum.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * Booking creation on PostgreSQL (docs/refactoring-plan.md, Ф8 part B): preparation outside
 * the transaction, then locks, re-checks and the write.
 * - a manual and an online booking sent at once into one slot give one booking;
 * - the idempotency key: the same key and body return the same booking, another body is 409;
 * - "any staff": a master taken between the preparation and the lock is replaced by a free one;
 * - adjustMissingStock receives missing stock on create and on edit;
 * - B18: a failed creation leaves no client behind.
 * The spec makes its own brand and removes it in afterAll; the app runs as API only.
 */
const url = process.env.TEST_DATABASE_URL;
const TIMEZONE = 'Europe/Minsk';
const MARK = `e2e-create-${randomUUID().slice(0, 8)}`;
const actor = { name: MARK, role: AuditActorRole.OWNER };
const phoneOf = (index: number) =>
  `+3752900${String(41_000 + index).padStart(5, '0')}`;
const PHONES = Array.from({ length: 40 }, (_, index) => phoneOf(index));
const traffic = { source: TrafficSource.DIRECT, detail: null, touch: null };
const attribution = {
  channel: BookingChannel.PUBLIC_PAGE,
  bookingPageId: null,
  bookingWidgetId: null,
};

interface World {
  brandId: string;
  locationId: string;
  serviceId: string;
  anna: string;
  boris: string;
  productId: string;
  productLocationId: string;
  date: string;
}

describe.skipIf(!url)('Booking creation on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let commands: BookingCommands;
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
    const staffIds: string[] = [];
    for (const name of ['Анна', 'Борис']) {
      const staff = await db.staff.create({
        data: { kind: 'PERSON', locationId: location.id, name },
      });
      await db.staffService.create({
        data: { kind: 'PERSON', staffId: staff.id, serviceId: service.id },
      });
      await db.staffShift.create({
        data: {
          staffId: staff.id,
          date: new Date(`${date}T00:00:00.000Z`),
          startTime: new Date('1970-01-01T09:00:00.000Z'),
          endTime: new Date('1970-01-01T20:00:00.000Z'),
        },
      });
      staffIds.push(staff.id);
    }
    const product = await db.product.create({
      data: {
        brandId: brand.id,
        name: `${MARK} шампунь`,
        unit: ProductUnit.PIECE,
        locations: {
          create: {
            locationId: location.id,
            retailPrice: '10.00',
            trackInventory: true,
          },
        },
      },
      include: { locations: true },
    });
    return {
      brandId: brand.id,
      locationId: location.id,
      serviceId: service.id,
      anna: staffIds[0],
      boris: staffIds[1],
      productId: product.id,
      productLocationId: product.locations[0].id,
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
        await tx.inventoryMovement.updateMany({
          where: { locationId },
          data: { reversedMovementId: null },
        });
        await tx.inventoryMovement.deleteMany({ where: { locationId } });
        await tx.inventoryDocument.deleteMany({ where: { locationId } });
        await tx.inventoryBalance.deleteMany({
          where: { productLocation: { locationId } },
        });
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
        await tx.product.deleteMany({ where: { brandId } });
        await tx.location.deleteMany({ where: { brandId } });
        await tx.brand.delete({ where: { id: brandId } });
      },
      { timeout: 60_000 },
    );
  }

  const nextPhone = () => phoneOf(phones++);

  function online(
    time: string,
    extra: Partial<PublicCreateBookingDto> = {},
  ): PublicCreateBookingDto {
    return {
      serviceIds: [world.serviceId],
      startAt: `${world.date}T${time}:00`,
      firstName: 'Гость',
      phone: nextPhone(),
      expectedTotal: '40.00',
      idempotencyKey: randomUUID(),
      ...extra,
    } as PublicCreateBookingDto;
  }

  function manual(
    time: string,
    extra: Partial<ManualCreateBookingDto> = {},
  ): ManualCreateBookingDto {
    return {
      serviceIds: [world.serviceId],
      startAt: `${world.date}T${time}:00`,
      firstName: 'Клиент',
      phone: nextPhone(),
      ...extra,
    } as ManualCreateBookingDto;
  }

  const createOnline = (dto: PublicCreateBookingDto) =>
    commands.createPublic(world.locationId, dto, attribution, traffic, {
      ip: '127.0.0.1',
    });

  const visitsAt = (time: string) =>
    db.bookingItem.findMany({
      where: {
        locationId: world.locationId,
        startAt: TimeUtils.localToUtc(`${world.date}T${time}:00`, TIMEZONE),
        booking: { deletedAt: null },
      },
      select: { staffId: true, bookingId: true },
    });

  function errorCodes(results: PromiseSettledResult<unknown>[]): string[] {
    return results.flatMap((result) =>
      result.status === 'rejected'
        ? [(result.reason as { errorCode?: string }).errorCode ?? 'unknown']
        : [],
    );
  }

  it('gives one booking for a manual and an online request into one slot', async () => {
    for (const time of ['09:00', '10:00', '11:00']) {
      const results = await Promise.allSettled([
        commands.createManual(
          world.locationId,
          manual(time, { staffId: world.anna }),
          actor,
        ),
        createOnline(online(time, { staffId: world.anna })),
      ]);
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(errorCodes(results)).toEqual(['BOOKING_SLOT_UNAVAILABLE']);
      expect(await visitsAt(time)).toHaveLength(1);
    }
  });

  it('replays an online request with the same key and refuses another body', async () => {
    const dto = online('12:00', { staffId: world.anna });
    const replays = await Promise.all([
      createOnline(dto),
      createOnline(dto),
      createOnline(dto),
    ]);
    expect(new Set(replays.map((booking) => booking.id)).size).toBe(1);
    expect(await visitsAt('12:00')).toHaveLength(1);
    expect((await createOnline({ ...dto })).id).toBe(replays[0].id);
    await expect(
      createOnline({ ...dto, notes: 'другая просьба' }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_IDEMPOTENCY_CONFLICT' });
  });

  it('replays a manual request with the same key; without a key every request books', async () => {
    const dto = manual('13:00', {
      staffId: world.anna,
      idempotencyKey: randomUUID(),
    });
    const first = await commands.createManual(world.locationId, dto, actor);
    const again = await commands.createManual(
      world.locationId,
      { ...dto },
      actor,
    );
    expect(again.id).toBe(first.id);
    await expect(
      commands.createManual(
        world.locationId,
        { ...dto, notes: 'другое' },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_IDEMPOTENCY_CONFLICT' });
    // The same body without a key is a new request: the master is busy now.
    await expect(
      commands.createManual(
        world.locationId,
        { ...dto, idempotencyKey: undefined },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_NO_STAFF_AVAILABLE' });
  });

  /**
   * Books the master the preparation picked right after it, before the transaction: the
   * request then finds the slot of its master taken under the lock.
   */
  function takePickedMaster(times: number) {
    const preparation = app.get(BookingCreatePreparation);
    const prepare = preparation.prepare.bind(preparation);
    let left = times;
    return vi
      .spyOn(preparation, 'prepare')
      .mockImplementation(async (...args) => {
        const prepared: PreparedBookingCreate = await prepare(...args);
        if (left-- > 0) {
          const [item] = prepared.scheduled.items;
          await db.booking.create({
            data: {
              number: Math.floor(Math.random() * 1000000000) + 1,
              locationId: world.locationId,
              startAt: item.startAt,
              endAt: item.endAt,
              status: BookingStatus.CONFIRMED,
              channel: BookingChannel.MANUAL,
              clientFirstName: 'Другой',
              clientLastName: '',
              items: {
                create: {
                  staffKind: 'PERSON',
                  locationId: world.locationId,
                  serviceId: world.serviceId,
                  staffId: item.staffId,
                  startAt: item.startAt,
                  endAt: item.endAt,
                  stage: 0,
                  serviceTitle: 'haircut',
                  serviceDuration: 60,
                  basePrice: 40,
                  staffPrice: 40,
                  listPrice: 40,
                  discountTotal: 0,
                  chargedPrice: 40,
                  staffName: item.staffName,
                },
              },
            },
          });
        }
        return prepared;
      });
  }

  it('picks another free master under the lock when the picked one was taken meanwhile', async () => {
    const spy = takePickedMaster(1);
    try {
      const booking = await createOnline(online('14:00'));
      const items = await visitsAt('14:00');
      expect(items).toHaveLength(2);
      expect(new Set(items.map((item) => item.staffId)).size).toBe(2);
      expect(items.map((item) => item.bookingId)).toContain(booking.id);
    } finally {
      spy.mockRestore();
    }
  });

  it('answers 409 when every master of "any staff" was taken meanwhile', async () => {
    await commands.createManual(
      world.locationId,
      manual('15:00', { staffId: world.anna }),
      actor,
    );
    const spy = takePickedMaster(1);
    try {
      await expect(createOnline(online('15:00'))).rejects.toMatchObject({
        errorCode: 'BOOKING_SLOT_UNAVAILABLE',
      });
    } finally {
      spy.mockRestore();
    }
  });

  it('books "any staff" requests sent at once on every free master and refuses the rest', async () => {
    const results = await Promise.allSettled(
      [0, 1, 2].map(() => createOnline(online('16:00'))),
    );
    const booked = results.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value as BookingWithItems] : [],
    );
    expect(booked).toHaveLength(2);
    expect(
      new Set(booked.map((booking) => booking.items[0].staffId)).size,
    ).toBe(2);
    expect(errorCodes(results)).toEqual(['BOOKING_SLOT_UNAVAILABLE']);
  });

  const stock = async () =>
    (
      await db.inventoryBalance.findUnique({
        where: { productLocationId: world.productLocationId },
      })
    )?.quantityOnHand.toString() ?? '0';

  const adjustments = () =>
    db.inventoryDocument.count({
      where: { locationId: world.locationId, reason: 'Найден при продаже' },
    });

  it('receives missing stock on create only for a user who may correct stock', async () => {
    const dto = (time: string) =>
      manual(time, {
        staffId: world.boris,
        products: [{ productId: world.productId, quantity: '1' }],
        confirmProducts: true,
        expectedProductTotal: '10.00',
        adjustMissingStock: true,
      });
    const before = await adjustments();
    const refused = dto('09:00');
    await expect(
      commands.createManual(world.locationId, refused, actor, {
        canOverridePrice: false,
        canAdjustStock: false,
      }),
    ).rejects.toMatchObject({ errorCode: 'INVENTORY_INSUFFICIENT_STOCK' });
    expect(await visitsAt('09:00')).toHaveLength(1);
    // B18: the new client was created in the transaction that failed after it.
    expect(
      await db.client.count({
        where: { brandId: world.brandId, phone: refused.phone },
      }),
    ).toBe(0);

    const booking = await commands.createManual(
      world.locationId,
      dto('09:00'),
      actor,
      { canOverridePrice: false, canAdjustStock: true },
    );
    expect(await adjustments()).toBe(before + 1);
    expect(await stock()).toBe('0');
    const order = await db.order.findFirstOrThrow({
      where: { bookingId: booking.id },
      include: {
        items: { where: { productLocationId: world.productLocationId } },
      },
    });
    expect(order.items[0].status).toBe('CONFIRMED');
  });

  it('receives missing stock on edit only for a user who may correct stock', async () => {
    const booking = await commands.createManual(
      world.locationId,
      manual('17:00', {
        staffId: world.boris,
        products: [{ productId: world.productId, quantity: '2' }],
      }),
      actor,
    );
    const order = await db.order.findFirstOrThrow({
      where: { bookingId: booking.id },
      include: {
        items: { where: { productLocationId: world.productLocationId } },
      },
    });
    const bookings = app.get(BookingsFacade);
    const edit = {
      confirmProductItemIds: [order.items[0].id],
      expectedProductTotal: '20.00',
      adjustMissingStock: true,
    };
    const before = await adjustments();
    await expect(
      bookings.update(
        await bookings.findById(booking.id),
        actor,
        edit,
        true,
        false,
      ),
    ).rejects.toMatchObject({ errorCode: 'INVENTORY_INSUFFICIENT_STOCK' });
    await bookings.update(
      await bookings.findById(booking.id),
      actor,
      edit,
      true,
      true,
    );
    expect(await adjustments()).toBe(before + 1);
    const item = await db.orderItem.findUniqueOrThrow({
      where: { id: order.items[0].id },
    });
    expect(item.status).toBe('CONFIRMED');
  });

  it('leaves no client behind when the slot is taken under the lock (B18)', async () => {
    const spy = takePickedMaster(2);
    try {
      const manualDto = manual('19:00', { staffId: world.anna });
      await expect(
        commands.createManual(world.locationId, manualDto, actor),
      ).rejects.toMatchObject({ errorCode: 'BOOKING_SLOT_UNAVAILABLE' });
      const onlineDto = online('19:00', { staffId: world.boris });
      await expect(createOnline(onlineDto)).rejects.toMatchObject({
        errorCode: 'BOOKING_SLOT_UNAVAILABLE',
      });
      expect(
        await db.client.count({
          where: {
            brandId: world.brandId,
            phone: { in: [manualDto.phone, onlineDto.phone] },
          },
        }),
      ).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });
});
