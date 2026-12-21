import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { TrafficSource } from '../src/modules/booking-traffic/enums/traffic-source.enum.js';
import { BookingCommands } from '../src/modules/bookings/booking-commands.js';
import { BookingsFacade } from '../src/modules/bookings/bookings.facade.js';
import { ManualCreateBookingDto } from '../src/modules/bookings/dto/manual-create-booking.dto.js';
import { PublicCreateBookingDto } from '../src/modules/bookings/dto/public-create-booking.dto.js';
import { BookingChannel } from '../src/modules/bookings/enums/booking-channel.enum.js';
import { WaitlistGuestStatus } from '../src/modules/bookings/enums/waitlist-guest-status.enum.js';
import { WaitlistGuestService } from '../src/modules/bookings/services/read/waitlist-guest.service.js';
import { BookingLifecycleService } from '../src/modules/bookings/services/write/booking-lifecycle.service.js';
import { GroupWaitlistJoinService } from '../src/modules/bookings/services/write/group-waitlist-join.service.js';
import { WaitlistEnrollmentService } from '../src/modules/bookings/services/write/waitlist-enrollment.service.js';
import { WaitlistGuestLeaveService } from '../src/modules/bookings/services/write/waitlist-guest-leave.service.js';
import { GroupSessionScope } from '../src/modules/group-sessions/enums/group-session-scope.enum.js';
import { GroupSessionCreateService } from '../src/modules/group-sessions/services/write/group-session-create.service.js';
import { GroupSessionUpdateService } from '../src/modules/group-sessions/services/write/group-session-update.service.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * The waitlist of group sessions on PostgreSQL (docs/companies-groups-tech.md, 6.6, 8.2): «Йога»
 * at 25,00 a seat. The enrollment runs as its subscriber would after each change. The spec makes
 * its own brand and removes it in afterAll; the app runs as API only.
 */
const url = process.env.TEST_DATABASE_URL;
const TIMEZONE = 'Europe/Minsk';
const MARK = `e2e-waitlist-${randomUUID().slice(0, 8)}`;
const actor = { name: MARK, role: AuditActorRole.OWNER };
const phoneOf = (index: number) =>
  `+3752900${String(52_000 + index).padStart(5, '0')}`;
const PHONES = Array.from({ length: 60 }, (_, index) => phoneOf(index));
const traffic = { source: TrafficSource.DIRECT, detail: null, touch: null };
const attribution = {
  channel: BookingChannel.PUBLIC_PAGE,
  bookingPageId: null,
  bookingWidgetId: null,
};

describe.skipIf(!url)('Group waitlist on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let commands: BookingCommands;
  let brandId: string;
  let locationId: string;
  let yogaId: string;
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
    const yoga = await db.service.create({
      data: {
        performerKind: 'PERSON',
        durationMode: 'FIXED',
        locationId,
        price: 25,
        durationMinutes: 60,
        title: 'Йога',
        kind: 'GROUP',
        groupSeats: 12,
        seatsPerBooking: 4,
      },
    });
    yogaId = yoga.id;
  }

  async function cleanup(id: string): Promise<void> {
    await db.$transaction(
      async (tx) => {
        const order = { locationId };
        await tx.domainEvent.deleteMany({ where: { brandId: id } });
        await tx.auditLog.deleteMany({ where: { brandId: id } });
        await tx.groupWaitlistEntry.deleteMany({ where: { locationId } });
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
    await db.staffService.create({
      data: { kind: 'PERSON', staffId: trainer.id, serviceId: yogaId },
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

  const bookOnline = (groupSessionId: string, partySize: number) =>
    commands.createPublic(
      locationId,
      {
        groupSessionId,
        partySize,
        firstName: 'Гость',
        phone: nextPhone(),
        expectedTotal: `${25 * partySize}.00`,
        idempotencyKey: randomUUID(),
      } as PublicCreateBookingDto,
      attribution,
      traffic,
      { ip: '127.0.0.1' },
    );

  const bookManual = (
    groupSessionId: string,
    partySize: number,
    phone = nextPhone(),
  ) =>
    commands.createManual(
      locationId,
      {
        groupSessionId,
        partySize,
        firstName: 'Клиент',
        phone,
      } as ManualCreateBookingDto,
      actor,
      { canOverridePrice: true, canAdjustStock: false },
    );

  const join = (sessionId: string, seats = 1, phone = nextPhone()) =>
    app.get(GroupWaitlistJoinService).join(
      locationId,
      sessionId,
      {
        idempotencyKey: randomUUID(),
        firstName: 'Ждущий',
        lastName: `${seats}`,
        phone,
        seats,
      },
      attribution,
      traffic,
      { ip: '127.0.0.1' },
    );

  const enroll = (sessionId: string) =>
    app.get(WaitlistEnrollmentService).enroll(sessionId);
  const cancel = async (bookingId: string) =>
    app
      .get(BookingLifecycleService)
      .cancel(
        await app.get(BookingsFacade).findById(bookingId),
        actor,
        'STAFF',
        {},
      );
  const entryOf = (id: string) =>
    db.groupWaitlistEntry.findUniqueOrThrow({ where: { id } });
  const seatsTaken = async (groupSessionId: string) => {
    const { _sum } = await db.booking.aggregate({
      where: { groupSessionId, status: { not: 'CANCELLED' } },
      _sum: { partySize: true },
    });
    return _sum.partySize ?? 0;
  };

  it('lets a guest join only a full session, once', async () => {
    const session = await openSession(2);
    await expect(join(session.id)).rejects.toMatchObject({
      errorCode: 'GROUP_SESSION_HAS_SEATS',
      payload: { seatsLeft: 2 },
    });
    const booked = nextPhone();
    await bookManual(session.id, 1, booked);
    await bookManual(session.id, 1);
    const phone = nextPhone();
    const first = await join(session.id, 1, phone);
    expect(first).toMatchObject({
      position: 1,
      entry: { status: 'WAITING', seats: 1, phoneUnverified: false },
    });
    await expect(join(session.id, 1, phone)).rejects.toMatchObject({
      errorCode: 'WAITLIST_ALREADY_JOINED',
    });
    await expect(join(session.id, 1, booked)).rejects.toMatchObject({
      errorCode: 'WAITLIST_ALREADY_JOINED',
    });
    expect((await join(session.id, 2)).position).toBe(2);
  });

  it('books the first guest when a seat frees up and keeps the seat for the line from everyone else', async () => {
    const session = await openSession(2);
    const a = await bookManual(session.id, 1);
    const b = await bookManual(session.id, 1);
    const first = await join(session.id);
    const second = await join(session.id);

    await cancel(a.id);
    // Until the line is booked, the seat is not offered online.
    await expect(bookOnline(session.id, 1)).rejects.toMatchObject({
      errorCode: 'GROUP_SESSION_FULL',
    });
    // A new guest joins behind: the seat is kept for the line.
    expect((await join(session.id)).position).toBe(3);
    expect(await enroll(session.id)).toBe(1);
    const enrolled = await entryOf(first.entry.id);
    expect(enrolled.status).toBe('ENROLLED');
    const booking = await db.booking.findUniqueOrThrow({
      where: { id: enrolled.bookingId! },
    });
    expect(booking).toMatchObject({
      groupSessionId: session.id,
      fromWaitlist: true,
      partySize: 1,
      status: 'CONFIRMED',
      channel: 'PUBLIC_PAGE',
      clientPhone: first.entry.phone,
    });
    const event = await db.domainEvent.findFirstOrThrow({
      where: { type: 'booking.created', subjectId: booking.id },
    });
    expect(event.data).toMatchObject({ origin: 'WAITLIST' });
    expect((await entryOf(second.entry.id)).status).toBe('WAITING');

    await cancel(b.id);
    expect(await enroll(session.id)).toBe(1);
    expect((await entryOf(second.entry.id)).status).toBe('ENROLLED');
    expect(await seatsTaken(session.id)).toBe(2);
    // Running again books nobody.
    expect(await enroll(session.id)).toBe(0);
  });

  it('lets the head of the line with two seats block the guests behind', async () => {
    const session = await openSession(2);
    const a = await bookManual(session.id, 1);
    const b = await bookManual(session.id, 1);
    const head = await join(session.id, 2);
    const behind = await join(session.id, 1);

    await cancel(a.id);
    expect(await enroll(session.id)).toBe(0);
    expect((await entryOf(behind.entry.id)).status).toBe('WAITING');

    await cancel(b.id);
    expect(await enroll(session.id)).toBe(1);
    expect(await entryOf(head.entry.id)).toMatchObject({ status: 'ENROLLED' });
    expect((await entryOf(behind.entry.id)).status).toBe('WAITING');
  });

  it('books exactly as many guests as seats freed up, in turn, whichever way the enrollments run (WaitlistEnrollment)', async () => {
    const session = await openSession(2);
    const a = await bookManual(session.id, 1);
    const b = await bookManual(session.id, 1);
    const line = [];
    for (let index = 0; index < 4; index++) line.push(await join(session.id));

    await cancel(a.id);
    await cancel(b.id);
    await app
      .get(GroupSessionUpdateService)
      .update(
        locationId,
        session.id,
        { scope: GroupSessionScope.THIS, seats: 3 },
        session.version,
        actor,
      );
    const runs = await Promise.allSettled([
      enroll(session.id),
      enroll(session.id),
      enroll(session.id),
    ]);
    for (const run of runs) expect(run.status).toBe('fulfilled');
    expect(await enroll(session.id)).toBe(0);

    const statuses = await Promise.all(
      line.map(async ({ entry }) => (await entryOf(entry.id)).status),
    );
    expect(statuses).toEqual(['ENROLLED', 'ENROLLED', 'ENROLLED', 'WAITING']);
    expect(await seatsTaken(session.id)).toBe(3);
  });

  it('lets staff book a guest out of turn and over the seats, and take a guest off the line', async () => {
    const session = await openSession(1);
    await bookManual(session.id, 1);
    const first = await join(session.id);
    const second = await join(session.id);
    const enrollment = app.get(WaitlistEnrollmentService);

    await expect(
      enrollment.enrollByStaff(session.id, second.entry.id, {
        actor,
        allowOverbook: false,
      }),
    ).rejects.toMatchObject({ errorCode: 'GROUP_SESSION_FULL' });
    const booking = await enrollment.enrollByStaff(
      session.id,
      second.entry.id,
      {
        actor,
        allowOverbook: true,
      },
    );
    expect(booking).toMatchObject({
      fromWaitlist: true,
      channel: 'PUBLIC_PAGE',
    });
    expect((await entryOf(second.entry.id)).status).toBe('ENROLLED');
    await expect(
      enrollment.enrollByStaff(session.id, second.entry.id, {
        actor,
        allowOverbook: true,
      }),
    ).rejects.toMatchObject({ errorCode: 'WAITLIST_ENTRY_CLOSED' });

    await enrollment.remove(session.id, first.entry.id, actor);
    await enrollment.remove(session.id, first.entry.id, actor);
    expect((await entryOf(first.entry.id)).status).toBe('REMOVED');
    expect(await seatsTaken(session.id)).toBe(2);
  });

  it('shows the guest their place, lets them leave and leads to the booking once booked', async () => {
    const session = await openSession(1);
    const taken = await bookManual(session.id, 1);
    const leaving = await join(session.id);
    const staying = await join(session.id);
    const guests = app.get(WaitlistGuestService);

    expect(await guests.view(await entryOf(staying.entry.id))).toMatchObject({
      status: WaitlistGuestStatus.WAITING,
      position: 2,
      serviceTitle: 'Йога',
      bookingId: null,
    });
    const view = await guests.view(await entryOf(staying.entry.id));
    expect(view.price.price.toFixed(2)).toBe('25.00');
    expect(view.waitlistUntil).toEqual(
      new Date(session.startAt.getTime() - 120 * 60_000),
    );

    const leave = app.get(WaitlistGuestLeaveService);
    expect((await leave.leave(leaving.entry)).status).toBe('LEFT');
    expect((await leave.leave(leaving.entry)).status).toBe('LEFT');
    expect((await guests.view(await entryOf(staying.entry.id))).position).toBe(
      1,
    );

    await cancel(taken.id);
    expect(await enroll(session.id)).toBe(1);
    const booked = await guests.view(await entryOf(staying.entry.id));
    expect(booked).toMatchObject({
      status: WaitlistGuestStatus.ENROLLED,
      position: null,
      waitlistUntil: null,
    });
    expect(booked.bookingId).not.toBeNull();
    await expect(leave.leave(staying.entry)).rejects.toMatchObject({
      errorCode: 'WAITLIST_ENTRY_CLOSED',
    });
    // A cancelled booking still leads to its page: it tells the guest the visit is off.
    await cancel(booked.bookingId!);
    expect((await guests.view(await entryOf(staying.entry.id))).bookingId).toBe(
      booked.bookingId,
    );
  });

  it('answers a repeated join with the same entry', async () => {
    const session = await openSession(1);
    await bookManual(session.id, 1);
    const dto = {
      idempotencyKey: randomUUID(),
      firstName: 'Ждущий',
      phone: nextPhone(),
      seats: 1,
    };
    const service = app.get(GroupWaitlistJoinService);
    const context = { ip: '127.0.0.1' };
    const [one, two] = await Promise.all([
      service.join(locationId, session.id, dto, attribution, traffic, context),
      service.join(locationId, session.id, dto, attribution, traffic, context),
    ]);
    expect(one.entry.id).toBe(two.entry.id);
  });
});
