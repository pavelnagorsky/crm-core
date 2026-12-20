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
import { BookingsFacade } from '../src/modules/bookings/bookings.facade.js';
import { BookingStatus } from '../src/modules/bookings/enums/booking-status.enum.js';
import { BookingClientService } from '../src/modules/bookings/services/booking-client.service.js';
import { PublicGroupSessionsService } from '../src/modules/bookings/services/read/public-group-sessions.service.js';
import { BookingLifecycleService } from '../src/modules/bookings/services/write/booking-lifecycle.service.js';
import { GroupParticipantService } from '../src/modules/bookings/services/write/group-participant.service.js';
import { GroupParticipantsSyncService } from '../src/modules/bookings/services/write/group-participants-sync.service.js';
import { GroupSessionScope } from '../src/modules/group-sessions/enums/group-session-scope.enum.js';
import { GroupSessionUpdateService } from '../src/modules/group-sessions/services/write/group-session-update.service.js';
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

  const fresh = (id: string) => app.get(BookingsFacade).findById(id);
  const participants = () => app.get(GroupParticipantService);
  const sync = () => app.get(GroupParticipantsSyncService);
  const priceOf = (booking: { items: { chargedPrice: unknown }[] }) =>
    Number(booking.items[0].chargedPrice);

  it('changes the seats of a booking: the price follows, the room is checked', async () => {
    const session = await openSession(4);
    const booking = await bookManual(session.id, 3);
    const fewer = await participants().changeSeats(
      await fresh(booking.id),
      { seats: 2 },
      actor,
    );
    expect(fewer).toMatchObject({ partySize: 2, items: [{ people: 2 }] });
    expect(priceOf(fewer)).toBe(50);
    await bookManual(session.id, 2);
    await expect(
      participants().changeSeats(await fresh(booking.id), { seats: 3 }, actor),
    ).rejects.toMatchObject({
      errorCode: 'GROUP_SESSION_FULL',
      payload: { seats: 4, taken: 4 },
    });
    await expect(
      participants().changeSeats(
        await fresh(booking.id),
        { seats: 6, allowOverbook: true },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_PARTY_NOT_ALLOWED' });
    const more = await participants().changeSeats(
      await fresh(booking.id),
      { seats: 3, allowOverbook: true },
      actor,
    );
    expect(priceOf(more)).toBe(75);
    expect(await seatsTaken(session.id)).toBe(5);
  });

  it('moves a booking to another session: time, trainer, freed and taken seats', async () => {
    const [from, to] = [await openSession(2), await openSession(2)];
    const booking = await bookManual(from.id, 2);
    const moved = await participants().moveToSession(
      await fresh(booking.id),
      { groupSessionId: to.id, allowOverbook: false, expectedTotal: null },
      actor,
    );
    expect(moved).toMatchObject({
      groupSessionId: to.id,
      groupSessionVersion: to.version,
      startAt: to.startAt,
      endAt: to.endAt,
      items: [{ staffId: to.staffId, startAt: to.startAt, endAt: to.endAt }],
    });
    expect([await seatsTaken(from.id), await seatsTaken(to.id)]).toEqual([
      0, 2,
    ]);
    const other = await bookManual(from.id, 1);
    await expect(
      participants().moveToSession(
        await fresh(other.id),
        { groupSessionId: to.id, allowOverbook: false, expectedTotal: null },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: 'GROUP_SESSION_FULL' });
  });

  it('two bookings change places at once without a deadlock', async () => {
    const [a, b] = [await openSession(12), await openSession(12)];
    for (let round = 0; round < 5; round++) {
      const first = await bookManual(a.id, 1);
      const second = await bookManual(b.id, 1);
      const move = async (id: string, groupSessionId: string) =>
        participants().moveToSession(
          await fresh(id),
          { groupSessionId, allowOverbook: false, expectedTotal: null },
          actor,
        );
      await Promise.all([move(first.id, b.id), move(second.id, a.id)]);
    }
    expect([await seatsTaken(a.id), await seatsTaken(b.id)]).toEqual([5, 5]);
  });

  it('brings a cancelled participant back only to a free seat, at the time the session has now', async () => {
    const session = await openSession(1);
    const lifecycle = app.get(BookingLifecycleService);
    const booking = await bookManual(session.id, 1);
    await lifecycle.cancel(await fresh(booking.id), actor, 'STAFF', {});
    const taker = await bookManual(session.id, 1);
    const restore = async () =>
      lifecycle.updateStatus(await fresh(booking.id), actor, {
        status: BookingStatus.CONFIRMED,
      });
    await expect(restore()).rejects.toMatchObject({
      errorCode: 'GROUP_SESSION_FULL',
    });
    await lifecycle.cancel(await fresh(taker.id), actor, 'STAFF', {});
    await app
      .get(GroupSessionUpdateService)
      .update(
        locationId,
        session.id,
        { scope: GroupSessionScope.THIS, startMinute: 6 * 60 + 15 },
        session.version,
        actor,
      );
    const now = await db.groupSession.findUniqueOrThrow({
      where: { id: session.id },
    });
    const restored = await restore();
    expect(now.startAt).not.toEqual(session.startAt);
    expect(restored).toMatchObject({
      status: 'CONFIRMED',
      startAt: now.startAt,
      groupSessionVersion: now.version,
      items: [{ startAt: now.startAt, endAt: now.endAt }],
    });
  });

  it('participants follow the session; a repeat changes nothing', async () => {
    const session = await openSession(12);
    const booking = await bookManual(session.id, 2);
    const cancelled = await bookManual(session.id, 1);
    await app
      .get(BookingLifecycleService)
      .cancel(await fresh(cancelled.id), actor, 'STAFF', {});
    const spare = await openSession(12);
    await app.get(GroupSessionUpdateService).update(
      locationId,
      session.id,
      {
        scope: GroupSessionScope.THIS,
        startMinute: 5 * 60 + 30,
        staffId: spare.staffId,
      },
      session.version,
      actor,
    );
    expect(await sync().sessionsBehind()).toContain(session.id);
    expect(await sync().syncSession(session.id)).toBe(1);
    const now = await db.groupSession.findUniqueOrThrow({
      where: { id: session.id },
    });
    const followed = await fresh(booking.id);
    expect(followed).toMatchObject({
      startAt: now.startAt,
      endAt: now.endAt,
      groupSessionVersion: now.version,
      items: [{ staffId: spare.staffId, startAt: now.startAt }],
    });
    expect(priceOf(followed)).toBe(50);
    expect((await fresh(cancelled.id)).startAt).toEqual(session.startAt);
    expect(await sync().syncSession(session.id)).toBe(0);
    expect((await fresh(booking.id)).version).toBe(followed.version);
    const event = await db.domainEvent.findFirstOrThrow({
      where: { subjectId: booking.id, type: 'booking.rescheduled' },
    });
    expect(event.data).toMatchObject({ origin: 'SESSION' });
  });

  it('a cancelled session cancels its bookings with the reason', async () => {
    const session = await openSession(12);
    const booking = await bookManual(session.id, 1);
    await app.get(GroupSessionCancelService).cancel(
      locationId,
      session.id,
      {
        scope: 'THIS',
        reason: 'Тренер заболел',
        expectedVersion: session.version,
      } as never,
      actor,
    );
    expect(await sync().syncSession(session.id)).toBe(1);
    expect(await fresh(booking.id)).toMatchObject({
      status: 'CANCELLED',
      cancellationReason: 'Тренер заболел',
      cancellationInitiator: 'SALON',
    });
    expect(await sync().syncSession(session.id)).toBe(0);
    await expect(
      app
        .get(BookingLifecycleService)
        .updateStatus(await fresh(booking.id), actor, {
          status: BookingStatus.CONFIRMED,
        }),
    ).rejects.toMatchObject({ errorCode: 'GROUP_SESSION_CLOSED' });
  });

  it('the general edit leaves time and staff to the session and keeps one booking per client', async () => {
    const session = await openSession(12);
    const bookings = app.get(BookingsFacade);
    const first = await bookManual(session.id, 1);
    const second = await bookManual(session.id, 1);
    await expect(
      bookings.update(await fresh(first.id), actor, {
        startAt: `${date}T21:00:00`,
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_GROUP_PARTICIPANT_LOCKED' });
    await expect(
      bookings.update(await fresh(second.id), actor, {
        clientId: first.clientId!,
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_GROUP_CLIENT_EXISTS' });
    const noted = await bookings.update(await fresh(first.id), actor, {
      notes: 'Коврик',
    });
    expect(noted.notes).toBe('Коврик');
  });

  it('shows guests the open sessions with the seats left', async () => {
    const schedule = app.get(PublicGroupSessionsService);
    const session = await openSession(3);
    await bookOnline(session.id, 2);
    const of = { staffId: session.staffId, serviceId: yogaId };
    const [day] = await schedule.list(locationId, of);
    expect(day).toMatchObject({
      date,
      sessions: [{ id: session.id, seatsLeft: 1, listPrice: null }],
    });
    expect(day.sessions[0].price.toFixed(2)).toBe('25.00');
    await bookOnline(session.id, 1);
    expect(await schedule.days(locationId, of)).toEqual([
      { date, hasSeats: false },
    ]);
    // Permanent members are still being enrolled: guests wait.
    await db.groupSession.update({
      where: { id: session.id },
      data: { openedAt: null },
    });
    expect(await schedule.list(locationId, of)).toEqual([]);
    await expect(bookOnline(session.id, 1)).rejects.toMatchObject({
      errorCode: 'GROUP_SESSION_CLOSED',
    });
  });

  it('a guest moves their seats to another session by the link, not to a time', async () => {
    const client = app.get(BookingClientService);
    const [from, to, small] = [
      await openSession(3),
      await openSession(2),
      await openSession(1),
    ];
    const { id } = await bookOnline(from.id, 2);
    const offered = (
      await client.availableSessions(await fresh(id), { from: date, to: date })
    ).flatMap((day) => day.sessions);
    const offer = offered.find((session) => session.id === to.id)!;
    expect(offer.price.toFixed(2)).toBe('50.00');
    expect(offered.some((session) => session.id === from.id)).toBe(true);
    expect(offered.some((session) => session.id === small.id)).toBe(false);

    await expect(
      client.availableSlots(await fresh(id), { from: date, to: date }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_GROUP_PARTICIPANT_LOCKED' });
    await expect(
      client.rescheduleByClient(await fresh(id), {
        startAt: `${date}T21:00:00`,
        expectedTotal: '50.00',
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_GROUP_PARTICIPANT_LOCKED' });
    await expect(
      client.rescheduleByClient(await fresh(id), {
        groupSessionId: small.id,
        expectedTotal: '50.00',
      }),
    ).rejects.toMatchObject({ errorCode: 'GROUP_SESSION_FULL' });

    const moved = await client.rescheduleByClient(await fresh(id), {
      groupSessionId: to.id,
      expectedTotal: '50.00',
    });
    expect(moved).toMatchObject({
      groupSessionId: to.id,
      startAt: to.startAt,
      partySize: 2,
    });
    expect([await seatsTaken(from.id), await seatsTaken(to.id)]).toEqual([
      0, 2,
    ]);
  });
});
