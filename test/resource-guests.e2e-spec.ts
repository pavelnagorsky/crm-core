import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { BookingCommands } from '../src/modules/bookings/booking-commands.js';
import { BookingsFacade } from '../src/modules/bookings/bookings.facade.js';
import { ManualCreateBookingDto } from '../src/modules/bookings/dto/manual-create-booking.dto.js';
import { BookingSetupService } from '../src/modules/bookings/services/setup/booking-setup.service.js';
import { StaffSelectionMode } from '../src/modules/bookings/enums/staff-selection-mode.enum.js';
import { PublicCreateBookingDto } from '../src/modules/bookings/dto/public-create-booking.dto.js';
import { BookingChannel } from '../src/modules/bookings/enums/booking-channel.enum.js';
import { TrafficSource } from '../src/modules/booking-traffic/enums/traffic-source.enum.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * Guests on a resource and several resources on PostgreSQL (docs/resources-rental-tech.md, 6):
 * «Сауна» for up to 8 guests, 4 in the price, 10,00 per extra guest; «Пул» for up to 4 people, one table each.
 * The spec makes its own brand and removes it in afterAll; the app runs as API only.
 */
const url = process.env.TEST_DATABASE_URL;
const TIMEZONE = 'Europe/Minsk';
const MARK = `e2e-guests-${randomUUID().slice(0, 8)}`;
const actor = { name: MARK, role: AuditActorRole.OWNER };
const phoneOf = (index: number) =>
  `+3752900${String(43_000 + index).padStart(5, '0')}`;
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
  saunaId: string;
  poolId: string;
  saunaRoomId: string;
  tableIds: string[];
  date: string;
}

describe.skipIf(!url)('Resource guests on PostgreSQL', () => {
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
    const sauna = await db.service.create({
      data: {
        performerKind: 'RESOURCE',
        durationMode: 'FIXED',
        locationId: location.id,
        title: 'Сауна',
        price: 60,
        durationMinutes: 120,
        peopleMax: 8,
        peopleIncluded: 4,
        extraPersonPrice: 10,
      },
    });
    const pool = await db.service.create({
      data: {
        performerKind: 'RESOURCE',
        durationMode: 'FIXED',
        locationId: location.id,
        title: 'Пул',
        price: 50,
        durationMinutes: 120,
        maxPartySize: 4,
      },
    });
    const room = await db.staff.create({
      data: { kind: 'RESOURCE', locationId: location.id, name: 'Сауна 1' },
    });
    await db.staffService.create({
      data: { kind: 'RESOURCE', staffId: room.id, serviceId: sauna.id },
    });
    const tableIds: string[] = [];
    for (const name of ['Стол 1', 'Стол 2']) {
      const table = await db.staff.create({
        data: { kind: 'RESOURCE', locationId: location.id, name },
      });
      await db.staffService.create({
        data: { kind: 'RESOURCE', staffId: table.id, serviceId: pool.id },
      });
      tableIds.push(table.id);
    }
    return {
      brandId: brand.id,
      locationId: location.id,
      saunaId: sauna.id,
      poolId: pool.id,
      saunaRoomId: room.id,
      tableIds,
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

  const createOnline = (
    serviceId: string,
    time: string,
    partySize: number,
    expectedTotal: string,
    extra: Partial<PublicCreateBookingDto> = {},
  ) =>
    commands.createPublic(
      world.locationId,
      {
        serviceIds: [serviceId],
        startAt: `${world.date}T${time}:00`,
        partySize,
        firstName: 'Гость',
        phone: phoneOf(phones++),
        expectedTotal,
        idempotencyKey: randomUUID(),
        ...extra,
      } as PublicCreateBookingDto,
      attribution,
      traffic,
      { ip: '127.0.0.1' },
    );

  it('books a sauna for 6: one line for 6 guests, 2 of them paid extra', async () => {
    const booking = await createOnline(world.saunaId, '12:00', 6, '80.00');
    expect(booking.items).toHaveLength(1);
    const [line] = booking.items;
    expect(line.staffId).toBe(world.saunaRoomId);
    expect(line.people).toBe(6);
    expect(Number(line.chargedPrice ?? line.listPrice)).toBe(80);
  });

  it('refuses more guests than the sauna takes', async () => {
    await expect(
      createOnline(world.saunaId, '15:00', 9, '110.00'),
    ).rejects.toMatchObject({
      errorCode: 'BOOKING_PEOPLE_INVALID',
    });
  });

  it('changes the guests in the cabinet: new price, the total is checked', async () => {
    const created = await createOnline(world.saunaId, '18:00', 4, '60.00');
    const bookings = app.get(BookingsFacade);
    const [line] = created.items;
    expect(line.people).toBe(4);

    const updated = await bookings.update(
      await bookings.findById(created.id),
      actor,
      {
        items: [{ id: line.id, people: 7 }],
        expectedTotal: '90.00',
      },
    );
    const [changed] = updated.items;
    expect(changed.people).toBe(7);
    expect(Number(changed.chargedPrice ?? changed.listPrice)).toBe(90);

    await expect(
      bookings.update(await bookings.findById(created.id), actor, {
        items: [{ id: line.id, people: 9 }],
        expectedTotal: '110.00',
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_PEOPLE_INVALID' });
  });

  it('books two tables at once on two distinct tables', async () => {
    const booking = await createOnline(world.poolId, '12:00', 2, '100.00');
    expect(booking.items).toHaveLength(2);
    const staffIds = booking.items.map((item) => item.staffId);
    expect(new Set(staffIds).size).toBe(2);
    expect([...staffIds].sort()).toEqual([...world.tableIds].sort());
    expect(booking.items.every((item) => item.clientShare)).toBe(true);
  });

  it('refuses a named table for a party of two', async () => {
    await expect(
      createOnline(world.poolId, '15:00', 2, '100.00', {
        staffId: world.tableIds[0],
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_STAFF_PARTY_CONFLICT' });
  });

  it('the cabinet books the picked table and another free one', async () => {
    const [first, second] = world.tableIds;
    const booking = await commands.createManual(
      world.locationId,
      {
        serviceIds: [world.poolId],
        staffId: second,
        items: [
          { serviceId: world.poolId, stage: 0 },
          { serviceId: world.poolId, stage: 0 },
        ],
        startAt: `${world.date}T18:00:00`,
        firstName: 'Клиент',
        phone: phoneOf(phones++),
      } as ManualCreateBookingDto,
      actor,
      { canOverridePrice: true, canAdjustStock: false },
    );
    expect(booking.items.map((item) => item.staffId)).toEqual([second, first]);
  });

  it('resolves two tables with the picked one as one choice for the visit', async () => {
    const resolved = await app
      .get(BookingSetupService)
      .resolveBookingSelection(world.locationId, {
        serviceIds: [world.poolId],
        staffId: world.tableIds[0],
        partySize: 2,
      });
    expect(resolved.staffSelection).toBe(StaffSelectionMode.SINGLE);
    expect(resolved.availableStaff.map((staff) => staff.id).sort()).toEqual(
      [...world.tableIds].sort(),
    );
  });
});
