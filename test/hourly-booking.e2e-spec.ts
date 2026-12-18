import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { BookingCommands } from '../src/modules/bookings/booking-commands.js';
import { BookingsFacade } from '../src/modules/bookings/bookings.facade.js';
import { ManualCreateBookingDto } from '../src/modules/bookings/dto/manual-create-booking.dto.js';
import { PublicCreateBookingDto } from '../src/modules/bookings/dto/public-create-booking.dto.js';
import { UpdateBookingDto } from '../src/modules/bookings/dto/update-booking.dto.js';
import { PublicAvailableSlotsRequestDto } from '../src/modules/bookings/dto/public-available-slots-request.dto.js';
import { PublicSlotPricingService } from '../src/modules/bookings/services/public-slot-pricing.service.js';
import { BookingChannel } from '../src/modules/bookings/enums/booking-channel.enum.js';
import { TrafficSource } from '../src/modules/booking-traffic/enums/traffic-source.enum.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * Hourly rental on PostgreSQL (docs/resources-rental-tech.md, 5.1 and 9: 8, 15, 16, 20, 24, 25): a table of a club
 * open 12:00-24:00 without shifts, «Пул» 25,00 per hour, 60-240 minutes by 30, cleanup 10 minutes.
 * The spec makes its own brand and removes it in afterAll; the app runs as API only.
 */
const url = process.env.TEST_DATABASE_URL;
const TIMEZONE = 'Europe/Minsk';
const MARK = `e2e-hourly-${randomUUID().slice(0, 8)}`;
const actor = { name: MARK, role: AuditActorRole.OWNER };
const phoneOf = (index: number) =>
  `+3752900${String(42_000 + index).padStart(5, '0')}`;
const PHONES = Array.from({ length: 10 }, (_, index) => phoneOf(index));
const traffic = { source: TrafficSource.DIRECT, detail: null, touch: null };
const attribution = {
  channel: BookingChannel.PUBLIC_PAGE,
  bookingPageId: null,
  bookingWidgetId: null,
};

interface World {
  brandId: string;
  locationId: string;
  poolId: string;
  tableId: string;
  date: string;
}

describe.skipIf(!url)('Hourly rental on PostgreSQL', () => {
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
        businessType: 'BILLIARDS',
        isBookingConfirmationRequired: false,
        advanceBookingWindowDays: 30,
        slotIntervalMinutes: 30,
        hoursDays: {
          create: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
            weekday,
            openMinute: 720,
            closeMinute: 1440,
          })),
        },
      },
    });
    const pool = await db.service.create({
      data: {
        performerKind: 'RESOURCE',
        durationMode: 'RANGE',
        locationId: location.id,
        title: 'Пул',
        price: 25,
        durationMinutes: 120,
        durationMinMinutes: 60,
        durationMaxMinutes: 240,
        durationStepMinutes: 30,
        bufferMinutes: 10,
      },
    });
    const table = await db.staff.create({
      data: { kind: 'RESOURCE', locationId: location.id, name: 'Стол 1' },
    });
    await db.staffService.create({
      data: { kind: 'RESOURCE', staffId: table.id, serviceId: pool.id },
    });
    return {
      brandId: brand.id,
      locationId: location.id,
      poolId: pool.id,
      tableId: table.id,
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
        await tx.location.deleteMany({ where: { brandId } });
        await tx.brand.delete({ where: { id: brandId } });
      },
      { timeout: 60_000 },
    );
  }

  const local = (time: string) =>
    TimeUtils.localToUtc(`${world.date}T${time}:00`, TIMEZONE);

  const createOnline = (time: string, minutes: number, expectedTotal: string) =>
    commands.createPublic(
      world.locationId,
      {
        serviceIds: [world.poolId],
        items: [{ serviceId: world.poolId, durationMinutes: minutes }],
        startAt: `${world.date}T${time}:00`,
        firstName: 'Гость',
        phone: phoneOf(phones++),
        expectedTotal,
        idempotencyKey: randomUUID(),
      } as PublicCreateBookingDto,
      attribution,
      traffic,
      { ip: '127.0.0.1' },
    );

  const createManual = (
    time: string,
    minutes: number,
    extra: Partial<ManualCreateBookingDto> = {},
  ) =>
    commands.createManual(
      world.locationId,
      {
        serviceIds: [world.poolId],
        items: [
          {
            serviceId: world.poolId,
            stage: 0,
            staffId: world.tableId,
            durationMinutes: minutes,
          },
        ],
        startAt: `${world.date}T${time}:00`,
        firstName: 'Клиент',
        phone: phoneOf(phones++),
        ...extra,
      } as ManualCreateBookingDto,
      actor,
      { canOverridePrice: true, canAdjustStock: false },
    );

  it('books a game up to closing and cuts the cleanup at 24:00', async () => {
    const booking = await createOnline('22:00', 120, '50.00');
    const [line] = booking.items;
    expect(line.staffId).toBe(world.tableId);
    expect(line.serviceDuration).toBe(120);
    expect(line.startAt).toEqual(local('22:00'));
    expect(line.endAt).toEqual(local('24:00'));
    expect(Number(line.chargedPrice ?? line.listPrice)).toBe(50);
  });

  it('gives each public slot the price of an hour, one table and not the whole game', async () => {
    const days = await app
      .get(PublicSlotPricingService)
      .getSlots(world.locationId, {
        serviceIds: [world.poolId],
        durations: [{ serviceId: world.poolId, minutes: 120 }],
        from: world.date,
        to: world.date,
      } as PublicAvailableSlotsRequestDto);
    const slot = days[0].slots.find((item) => item.time === '12:00');
    expect(slot?.price.toString()).toBe('50');
    expect(slot?.hourPrice?.toString()).toBe('25');
  });

  it('refuses a game that would run past closing and a length off the grid', async () => {
    // «Any table»: no table is free for the whole game before closing.
    await expect(createOnline('22:30', 120, '50.00')).rejects.toMatchObject({
      errorCode: 'BOOKING_NO_STAFF_AVAILABLE',
    });
    await expect(createOnline('12:00', 75, '31.25')).rejects.toMatchObject({
      errorCode: 'BOOKING_DURATION_INVALID',
    });
  });

  it('prices a 50 minute cabinet game to the kopeck and keeps the whole cleanup mid-day', async () => {
    const booking = await createManual('12:00', 50);
    const [line] = booking.items;
    expect(line.serviceDuration).toBe(50);
    expect(line.endAt).toEqual(local('13:00'));
    expect(Number(line.listPrice)).toBe(20.83);
  });

  it('extends a game: new price, the custom price goes, the next start moves', async () => {
    const created = await createManual('15:00', 60, {
      items: [
        {
          serviceId: world.poolId,
          stage: 0,
          staffId: world.tableId,
          durationMinutes: 60,
          customPrice: '20.00',
        },
      ],
    } as Partial<ManualCreateBookingDto>);
    const bookings = app.get(BookingsFacade);
    const line = created.items[0];
    expect(Number(line.customPrice)).toBe(20);

    // The total the administrator saw is required with a new length (ValidationPipe).
    const errors = await validate(
      plainToInstance(UpdateBookingDto, {
        items: [{ id: line.id, durationMinutes: 90 }],
      }),
    );
    expect(errors.map((error) => error.property)).toContain('expectedTotal');

    const updated = await bookings.update(
      await bookings.findById(created.id),
      actor,
      {
        items: [{ id: line.id, durationMinutes: 90 }],
        expectedTotal: '37.50',
      },
    );
    const [extended] = updated.items;
    expect(extended.serviceDuration).toBe(90);
    expect(extended.endAt).toEqual(local('16:40'));
    expect(extended.customPrice).toBeNull();
    expect(Number(extended.chargedPrice ?? extended.listPrice)).toBe(37.5);
  });

  it('keeps the duration mode, the grid and the promotion length in the database', async () => {
    await expect(
      db.service.update({
        where: { id: world.poolId },
        data: { durationMode: 'FIXED' },
      }),
    ).rejects.toThrow(/durationMode never changes/);
    await expect(
      db.service.update({
        where: { id: world.poolId },
        data: { durationMinutes: 75 },
      }),
    ).rejects.toThrow(/check constraint/i);
    await expect(
      db.service.update({
        where: { id: world.poolId },
        data: { durationStepMinutes: 45 },
      }),
    ).rejects.toThrow(/check constraint/i);
    await expect(
      db.priceRule.create({
        data: {
          locationId: world.locationId,
          kind: 'SURCHARGE',
          scheduleType: 'WEEKLY',
          name: 'Вечер',
          valueType: 'PERCENT',
          value: 30,
          minDurationMinutes: 180,
        } as Prisma.PriceRuleUncheckedCreateInput,
      }),
    ).rejects.toThrow(/check constraint|PriceRule_min_duration_check/i);
  });

  it('books two tables online for the picked length', async () => {
    const service = await db.service.create({
      data: {
        performerKind: 'RESOURCE',
        durationMode: 'RANGE',
        locationId: world.locationId,
        title: 'Пул на двоих',
        price: 25,
        durationMinutes: 120,
        durationMinMinutes: 60,
        durationMaxMinutes: 240,
        durationStepMinutes: 30,
        maxPartySize: 2,
      },
    });
    const tableIds: string[] = [];
    for (const name of ['Стол 2', 'Стол 3']) {
      const table = await db.staff.create({
        data: { kind: 'RESOURCE', locationId: world.locationId, name },
      });
      await db.staffService.create({
        data: { kind: 'RESOURCE', staffId: table.id, serviceId: service.id },
      });
      tableIds.push(table.id);
    }
    const booking = await commands.createPublic(
      world.locationId,
      {
        items: [{ serviceId: service.id, durationMinutes: 90 }],
        partySize: 2,
        startAt: `${world.date}T13:00:00`,
        firstName: 'Гость',
        phone: phoneOf(phones++),
        expectedTotal: '75.00',
        idempotencyKey: randomUUID(),
      } as PublicCreateBookingDto,
      attribution,
      traffic,
      { ip: '127.0.0.1' },
    );
    expect(booking.items).toHaveLength(2);
    expect(booking.items.every((item) => item.serviceDuration === 90)).toBe(
      true,
    );
    expect(booking.items.map((item) => item.staffId).sort()).toEqual(
      [...tableIds].sort(),
    );
  });
});
