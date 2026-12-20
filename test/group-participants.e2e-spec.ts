import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { TrafficSource } from '../src/modules/booking-traffic/enums/traffic-source.enum.js';
import { BookingCommands } from '../src/modules/bookings/booking-commands.js';
import { ManualCreateBookingDto } from '../src/modules/bookings/dto/manual-create-booking.dto.js';
import { PublicCreateBookingDto } from '../src/modules/bookings/dto/public-create-booking.dto.js';
import { BookingChannel } from '../src/modules/bookings/enums/booking-channel.enum.js';
import { GroupSessionCancelService } from '../src/modules/group-sessions/services/write/group-session-cancel.service.js';
import { GroupSessionCreateService } from '../src/modules/group-sessions/services/write/group-session-create.service.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * Seats of group sessions on PostgreSQL (docs/companies-groups-tech.md, 6.2): «Йога» for 12,
 * 25,00 a seat, up to 5 seats in one booking. The spec makes its own brand and removes it in
 * afterAll; the app runs as API only.
 */
const url = process.env.TEST_DATABASE_URL;
const TIMEZONE = 'Europe/Minsk';
const MARK = `e2e-seats-${randomUUID().slice(0, 8)}`;
const actor = { name: MARK, role: AuditActorRole.OWNER };
const phoneOf = (index: number) =>
  `+3752900${String(51_000 + index).padStart(5, '0')}`;
const PHONES = Array.from({ length: 60 }, (_, index) => phoneOf(index));
const traffic = { source: TrafficSource.DIRECT, detail: null, touch: null };
const attribution = {
  channel: BookingChannel.PUBLIC_PAGE,
  bookingPageId: null,
  bookingWidgetId: null,
};

describe.skipIf(!url)('Group participants on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let commands: BookingCommands;
  let brandId: string;
  let locationId: string;
  let yogaId: string;
  let massageId: string;
  let phones = 0;
  let hours = 0;
  const appRole = process.env.APP_ROLE;
  const date = TimeUtils.addDaysStr(
    TimeUtils.zonedDateStr(new Date(), TIMEZONE),
    4,
  );
  const nextPhone = () => phoneOf(phones++);

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await seed();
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

  async function seed(): Promise<void> {
    await db.verifiedPhone.createMany({
      data: PHONES.map((phone) => ({
        phone,
        verifiedAt: new Date(),
        lastUsedAt: new Date(),
      })),
      skipDuplicates: true,
    });
    const brand = await db.brand.create({ data: { name: MARK } });
    brandId = brand.id;
    const location = await db.location.create({
      data: {
        brandId,
        name: MARK,
        countryCode: 'BY',
        currency: 'BYN',
        timezone: TIMEZONE,
        features: ['PEOPLE', 'GROUPS'],
        isBookingConfirmationRequired: false,
        advanceBookingWindowDays: 30,
        hoursDays: {
          create: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
            weekday,
            openMinute: 0,
            closeMinute: 1440,
          })),
        },
      },
    });
    locationId = location.id;
    const service = {
      performerKind: 'PERSON',
      durationMode: 'FIXED',
      locationId,
      price: 25,
      durationMinutes: 60,
    } as const;
    const yoga = await db.service.create({
      data: {
        ...service,
        title: 'Йога',
        kind: 'GROUP',
        groupSeats: 12,
        seatsPerBooking: 5,
      },
    });
    yogaId = yoga.id;
    const massage = await db.service.create({
      data: { ...service, title: 'Массаж' },
    });
    massageId = massage.id;
  }

  async function cleanup(id: string): Promise<void> {
    await db.$transaction(
      async (tx) => {
        const order = { locationId };
        await tx.domainEvent.deleteMany({ where: { brandId: id } });
        await tx.auditLog.deleteMany({ where: { brandId: id } });
        await tx.payment.deleteMany({ where: { order } });
        await tx.paymentOperation.deleteMany({ where: { order } });
        await tx.orderOperation.deleteMany({ where: { order } });
        await tx.booking.deleteMany({ where: { locationId } });
        await tx.order.deleteMany({ where: { locationId } });
        await tx.client.deleteMany({ where: { brandId: id } });
        await tx.groupSession.deleteMany({ where: { locationId } });
        await tx.groupSeries.deleteMany({ where: { locationId } });
        await tx.location.deleteMany({ where: { brandId: id } });
        await tx.brand.delete({ where: { id } });
      },
      { timeout: 60_000 },
    );
  }

  /** A session with its own trainer at its own hour. */
  const openSession = async (seats: number) => {
    const trainer = await db.staff.create({
      data: { kind: 'PERSON', locationId, name: `Тренер ${hours}` },
    });
    await db.staffService.createMany({
      data: [yogaId, massageId].map((serviceId) => ({
        kind: 'PERSON' as const,
        staffId: trainer.id,
        serviceId,
      })),
    });
    const hour = String(8 + (hours++ % 12)).padStart(2, '0');
    const { sessions } = await app.get(GroupSessionCreateService).create(
      locationId,
      {
        serviceId: yogaId,
        staffId: trainer.id,
        startAt: TimeUtils.localToUtc(
          `${date}T${hour}:00:00`,
          TIMEZONE,
        ).toISOString(),
        seats,
      },
      actor,
    );
    return db.groupSession.findUniqueOrThrow({
      where: { id: sessions[0].id },
    });
  };

  const bookOnline = (
    groupSessionId: string,
    partySize: number,
    extra: Partial<PublicCreateBookingDto> = {},
  ) =>
    commands.createPublic(
      locationId,
      {
        groupSessionId,
        partySize,
        firstName: 'Гость',
        phone: nextPhone(),
        expectedTotal: `${25 * partySize}.00`,
        idempotencyKey: randomUUID(),
        ...extra,
      } as PublicCreateBookingDto,
      attribution,
      traffic,
      { ip: '127.0.0.1' },
    );

  const bookManual = (
    groupSessionId: string,
    partySize: number,
    extra: Partial<ManualCreateBookingDto> = {},
  ) =>
    commands.createManual(
      locationId,
      {
        groupSessionId,
        partySize,
        firstName: 'Клиент',
        phone: nextPhone(),
        ...extra,
      } as ManualCreateBookingDto,
      actor,
      { canOverridePrice: true, canAdjustStock: false },
    );

  const seatsTaken = async (groupSessionId: string) => {
    const { _sum } = await db.booking.aggregate({
      where: { groupSessionId, status: { not: 'CANCELLED' } },
      _sum: { partySize: true },
    });
    return _sum.partySize ?? 0;
  };

  it('books seats online: one line at the time and with the trainer of the session', async () => {
    const session = await openSession(12);
    const booking = await bookOnline(session.id, 2);
    expect(booking).toMatchObject({
      groupSessionId: session.id,
      groupSessionVersion: session.version,
      partySize: 2,
      startAt: session.startAt,
      endAt: session.endAt,
      status: 'CONFIRMED',
    });
    expect(booking.items).toHaveLength(1);
    const [line] = booking.items;
    expect(line).toMatchObject({ staffId: session.staffId, people: 2 });
    expect(Number(line.chargedPrice ?? line.listPrice)).toBe(50);
  });

  it('gives the last seats to one of many guests at once', async () => {
    const session = await openSession(5);
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => bookOnline(session.id, 2)),
    );
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(
      2,
    );
    for (const result of results)
      if (result.status === 'rejected')
        expect(result.reason).toMatchObject({
          errorCode: 'GROUP_SESSION_FULL',
        });
    expect(await seatsTaken(session.id)).toBe(4);
  });

  it('books over the seats only from the cabinet and only when confirmed', async () => {
    const session = await openSession(1);
    await bookManual(session.id, 1);
    await expect(bookManual(session.id, 1)).rejects.toMatchObject({
      errorCode: 'GROUP_SESSION_FULL',
      payload: { seats: 1, taken: 1 },
    });
    await bookManual(session.id, 1, { allowOverbook: true });
    expect(await seatsTaken(session.id)).toBe(2);
    await expect(
      bookOnline(session.id, 1, { allowOverbook: true } as never),
    ).rejects.toMatchObject({ errorCode: 'GROUP_SESSION_FULL' });
  });

  it('keeps one active booking of a client in a session, also for two requests at once', async () => {
    const session = await openSession(12);
    const phone = nextPhone();
    const results = await Promise.allSettled([
      bookOnline(session.id, 1, { phone }),
      bookOnline(session.id, 1, { phone }),
    ]);
    const refused = results.filter((result) => result.status === 'rejected');
    expect(refused).toHaveLength(1);
    expect(refused[0].reason).toMatchObject({
      errorCode: 'BOOKING_GROUP_CLIENT_EXISTS',
    });
    expect(await seatsTaken(session.id)).toBe(1);
    // Guests without a client card are not compared.
    await bookManual(session.id, 1, { anonymous: true });
    await bookManual(session.id, 1, { anonymous: true });
    expect(await seatsTaken(session.id)).toBe(3);
  });

  it('limits the seats of one booking: 4 online, the number of the service in the cabinet', async () => {
    const session = await openSession(12);
    await expect(bookOnline(session.id, 5)).rejects.toMatchObject({
      errorCode: 'BOOKING_PARTY_NOT_ALLOWED',
    });
    await expect(bookManual(session.id, 6)).rejects.toMatchObject({
      errorCode: 'BOOKING_PARTY_NOT_ALLOWED',
    });
    const booking = await bookManual(session.id, 5);
    expect(booking.partySize).toBe(5);
  });

  it('refuses a cancelled session, a group service without a session and a session with its own services', async () => {
    const session = await openSession(12);
    await expect(
      bookManual(session.id, 1, { serviceIds: [massageId] }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_SELECTION_CONFLICT' });
    await expect(
      commands.createManual(
        locationId,
        {
          serviceIds: [yogaId],
          staffId: session.staffId,
          startAt: `${date}T21:00:00`,
          firstName: 'Клиент',
          phone: nextPhone(),
        } as ManualCreateBookingDto,
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: 'GROUP_SERVICE_NEEDS_SESSION' });
    await app
      .get(GroupSessionCancelService)
      .cancel(
        locationId,
        session.id,
        { scope: 'THIS', expectedVersion: session.version } as never,
        actor,
      );
    await expect(bookManual(session.id, 1)).rejects.toMatchObject({
      errorCode: 'GROUP_SESSION_CLOSED',
    });
    await expect(bookOnline(session.id, 1)).rejects.toMatchObject({
      errorCode: 'GROUP_SESSION_CLOSED',
    });
  });

  it('books by the session as it is now when it moves at the same moment', async () => {
    const session = await openSession(12);
    const movedStart = new Date(session.startAt.getTime() + 15 * 60_000);
    const movedEnd = new Date(session.endAt.getTime() + 15 * 60_000);
    const [booking] = await Promise.all([
      bookManual(session.id, 1),
      db.groupSession.update({
        where: { id: session.id },
        data: {
          startAt: movedStart,
          endAt: movedEnd,
          version: { increment: 1 },
        },
      }),
    ]);
    const now = await db.groupSession.findUniqueOrThrow({
      where: { id: session.id },
    });
    // Either written before the move, or at the new time; never a mix of the two.
    expect([
      [session.startAt.toISOString(), session.version],
      [now.startAt.toISOString(), now.version],
    ]).toContainEqual([
      booking.startAt.toISOString(),
      booking.groupSessionVersion,
    ]);
  });
});
