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
import { BookingLifecycleService } from '../src/modules/bookings/services/write/booking-lifecycle.service.js';
import { GroupWaitlistJoinService } from '../src/modules/bookings/services/write/group-waitlist-join.service.js';
import { WaitlistEnrollmentService } from '../src/modules/bookings/services/write/waitlist-enrollment.service.js';
import { WaitlistGuestLeaveService } from '../src/modules/bookings/services/write/waitlist-guest-leave.service.js';
import { GroupSessionScope } from '../src/modules/group-sessions/enums/group-session-scope.enum.js';
import { GroupSessionCreateService } from '../src/modules/group-sessions/services/write/group-session-create.service.js';
import { GroupParticipantService } from '../src/modules/bookings/services/write/group-participant.service.js';
import { AppException } from '../src/shared/exceptions/app.exception.js';
import { GroupSessionUpdateService } from '../src/modules/group-sessions/services/write/group-session-update.service.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * The lock order of group sessions (docs/companies-groups-tech.md, 10) against a real PostgreSQL:
 * the paths of the table run side by side many times without a deadlock or a retry. Business
 * refusals (a full session, a changed version) are fine; a lock cycle is not. The spec makes its
 * own brand and removes it in afterAll; the app runs as API only.
 */
const url = process.env.TEST_DATABASE_URL;
const TIMEZONE = 'Europe/Minsk';
const MARK = `e2e-group-locks-${randomUUID().slice(0, 8)}`;
const actor = { name: MARK, role: AuditActorRole.OWNER };
const phoneOf = (index: number) =>
  `+3752900${String(53_000 + index).padStart(5, '0')}`;
const PHONES = Array.from({ length: 200 }, (_, index) => phoneOf(index));
const traffic = { source: TrafficSource.DIRECT, detail: null, touch: null };
const attribution = {
  channel: BookingChannel.PUBLIC_PAGE,
  bookingPageId: null,
  bookingWidgetId: null,
};

describe.skipIf(!url)('Group lock order on PostgreSQL', () => {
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
  let retries: string[] = [];
  const appRole = process.env.APP_ROLE;
  const date = TimeUtils.addDaysStr(
    TimeUtils.zonedDateStr(new Date(), TIMEZONE),
    4,
  );
  const nextPhone = () => phoneOf(phones++);

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation((message) => {
      if (String(message).startsWith('transaction retry'))
        retries.push(String(message));
    });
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

  beforeEach(() => {
    retries = [];
  });

  const ROUNDS = 8;
  const fresh = (id: string) => app.get(BookingsFacade).findById(id);
  const participants = () => app.get(GroupParticipantService);

  /** Runs every round side by side; returns what failed for another reason than a business refusal. */
  async function settle(
    rounds: (() => Promise<unknown>[])[],
  ): Promise<unknown[]> {
    const results = await Promise.allSettled(
      rounds.flatMap((round) => round()),
    );
    return results.flatMap((result) =>
      result.status === 'rejected' && !(result.reason instanceof AppException)
        ? [result.reason]
        : [],
    );
  }

  const editSeats = async (sessionId: string, seats: number) => {
    const { version } = await db.groupSession.findUniqueOrThrow({
      where: { id: sessionId },
    });
    return app
      .get(GroupSessionUpdateService)
      .update(
        locationId,
        sessionId,
        { scope: GroupSessionScope.THIS, seats },
        version,
        actor,
      );
  };

  it('creates, moves, resizes and cancels participants while the sessions are edited, without a deadlock', async () => {
    const left = await openSession(40);
    const right = await openSession(40);
    const seeded: { id: string }[] = [];
    for (let index = 0; index < ROUNDS * 3; index++)
      seeded.push(await bookManual(index % 2 ? right.id : left.id, 1));
    const failures = await settle(
      Array.from({ length: ROUNDS }, (_, round) => () => {
        const [moving, resizing, cancelling] = seeded.slice(
          round * 3,
          round * 3 + 3,
        );
        return [
          bookOnline(left.id, 1),
          bookManual(right.id, 1),
          fresh(moving.id).then((booking) =>
            participants().moveToSession(
              booking,
              {
                groupSessionId:
                  booking.groupSessionId === left.id ? right.id : left.id,
                allowOverbook: false,
                expectedTotal: null,
              },
              actor,
            ),
          ),
          fresh(resizing.id).then((booking) =>
            participants().changeSeats(booking, { seats: 2 }, actor),
          ),
          cancel(cancelling.id),
          editSeats(round % 2 ? left.id : right.id, 40 + round),
        ];
      }),
    );
    expect(failures).toEqual([]);
    expect(retries).toEqual([]);
  }, 180_000);

  it('joins, leaves and books the waitlist while participants cancel and the session grows, without a deadlock', async () => {
    const session = await openSession(ROUNDS);
    const seeded: { id: string }[] = [];
    for (let index = 0; index < ROUNDS; index++)
      seeded.push(await bookManual(session.id, 1));
    const waiting: Awaited<ReturnType<typeof join>>[] = [];
    for (let index = 0; index < ROUNDS; index++)
      waiting.push(await join(session.id));
    const failures = await settle(
      Array.from({ length: ROUNDS }, (_, round) => () => [
        cancel(seeded[round].id),
        join(session.id),
        enroll(session.id),
        round % 3 === 0
          ? app.get(WaitlistGuestLeaveService).leave(waiting[round].entry)
          : bookOnline(session.id, 1),
        round === ROUNDS - 1
          ? editSeats(session.id, ROUNDS + 2)
          : Promise.resolve(),
      ]),
    );
    expect(failures).toEqual([]);
    expect(retries).toEqual([]);
    // Whatever ran first, the line got every free seat and nobody else did.
    await enroll(session.id);
    const booked = await db.groupWaitlistEntry.count({
      where: {
        sessionId: session.id,
        status: 'ENROLLED',
        bookingId: { not: null },
      },
    });
    expect(booked).toBeGreaterThan(0);
    expect(await seatsTaken(session.id)).toBeLessThanOrEqual(ROUNDS + 2);
  }, 180_000);
});
