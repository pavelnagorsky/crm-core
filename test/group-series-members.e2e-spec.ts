import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { GroupSession, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { BookingCommands } from '../src/modules/bookings/booking-commands.js';
import { EnrollInSeriesDto } from '../src/modules/bookings/dto/enroll-in-series.dto.js';
import { ManualCreateBookingDto } from '../src/modules/bookings/dto/manual-create-booking.dto.js';
import { GroupSessionWindowService } from '../src/modules/bookings/services/read/group-session-window.service.js';
import { GroupSeriesEnrollmentService } from '../src/modules/bookings/services/write/group-series-enrollment.service.js';
import { GroupSeriesFillService } from '../src/modules/bookings/services/write/group-series-fill.service.js';
import { GroupSeriesGenerator } from '../src/modules/group-sessions/services/write/group-series-generator.service.js';
import { GroupSessionCreateService } from '../src/modules/group-sessions/services/write/group-session-create.service.js';
import { GroupSessionUpdateService } from '../src/modules/group-sessions/services/write/group-session-update.service.js';
import { GroupSessionScope } from '../src/modules/group-sessions/enums/group-session-scope.enum.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * Permanent members of a series on PostgreSQL (docs/companies-groups-tech.md, 6.3): «Йога»,
 * 25,00 a seat, weekly for four weeks. The spec makes its own brand and removes it in afterAll;
 * the app runs as API only, so the event of the generator is handled by hand.
 */
const url = process.env.TEST_DATABASE_URL;
const TIMEZONE = 'Europe/Minsk';
const MARK = `e2e-members-${randomUUID().slice(0, 8)}`;
const actor = { name: MARK, role: AuditActorRole.OWNER };
const DAY_MS = 86_400_000;

describe.skipIf(!url)('Permanent members of a series on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let brandId: string;
  let locationId: string;
  let yogaId: string;
  let phones = 0;
  let serial = 0;
  const appRole = process.env.APP_ROLE;
  const today = TimeUtils.zonedDateStr(new Date(), TIMEZONE);
  const first = TimeUtils.addDaysStr(today, 2);
  const nextPhone = () => `+3752900${String(61_000 + phones++)}`;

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

  async function seed(): Promise<void> {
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
        title: 'Йога',
        price: 25,
        durationMinutes: 60,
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
        await tx.payment.deleteMany({ where: { order } });
        await tx.paymentOperation.deleteMany({ where: { order } });
        await tx.orderOperation.deleteMany({ where: { order } });
        await tx.booking.deleteMany({ where: { locationId } });
        await tx.abonementCounter.deleteMany({
          where: { account: { brandId: id } },
        });
        await tx.loyaltyAccount.deleteMany({ where: { brandId: id } });
        await tx.order.deleteMany({ where: { locationId } });
        await tx.abonementTemplate.deleteMany({ where: { brandId: id } });
        await tx.groupSession.deleteMany({ where: { locationId } });
        await tx.groupSeries.deleteMany({ where: { locationId } });
        await tx.client.deleteMany({ where: { brandId: id } });
        await tx.location.deleteMany({ where: { brandId: id } });
        await tx.brand.delete({ where: { id } });
      },
      { timeout: 60_000 },
    );
  }

  /** Four weekly sessions with their own trainer; `openEnd` - without a last day. */
  const openSeries = async (seats = 12, openEnd = false) => {
    const trainer = await db.staff.create({
      data: {
        kind: 'PERSON',
        locationId,
        name: `Тренер ${randomUUID().slice(0, 4)}`,
      },
    });
    await db.staffService.create({
      data: { kind: 'PERSON', staffId: trainer.id, serviceId: yogaId },
    });
    const { seriesId } = await app.get(GroupSessionCreateService).create(
      locationId,
      {
        serviceId: yogaId,
        staffId: trainer.id,
        startAt: TimeUtils.localToUtc(
          `${first}T18:00:00`,
          TIMEZONE,
        ).toISOString(),
        seats,
        repeat: {
          weekdays: [new Date(`${first}T00:00:00Z`).getUTCDay() || 7],
          until: openEnd ? null : TimeUtils.addDaysStr(first, 21),
        },
      },
      actor,
    );
    return { seriesId: seriesId!, sessions: await sessionsOf(seriesId!) };
  };

  const sessionsOf = (seriesId: string) =>
    db.groupSession.findMany({
      where: { seriesId },
      orderBy: { startAt: 'asc' },
    });
  const client = async () =>
    (
      await db.client.create({
        data: {
          brandId,
          firstName: 'Вера',
          lastName: 'Ткач',
          phone: nextPhone(),
        },
      })
    ).id;
  const enroll = (session: GroupSession, dto: Partial<EnrollInSeriesDto>) =>
    app
      .get(GroupSeriesEnrollmentService)
      .enroll(session, dto as EnrollInSeriesDto, actor);
  const leave = (session: GroupSession, bookingId: string) =>
    app.get(GroupSeriesEnrollmentService).leave(session, bookingId, actor);
  const fill = (seriesId: string, sessions: readonly GroupSession[]) =>
    app.get(GroupSeriesFillService).fill(
      seriesId,
      sessions.map((session) => session.id),
    );
  const book = (groupSessionId: string, partySize: number) =>
    app.get(BookingCommands).createManual(
      locationId,
      {
        groupSessionId,
        partySize,
        firstName: 'Клиент',
        phone: nextPhone(),
      } as ManualCreateBookingDto,
      actor,
    );
  const bookingsOf = (clientId: string) =>
    db.booking.findMany({
      where: { clientId },
      orderBy: { startAt: 'asc' },
      include: { items: true },
    });
  const eventsOf = (type: string, seriesId: string) =>
    db.domainEvent.findMany({ where: { brandId, type, subjectId: seriesId } });

  /** An abonement for `visits` classes. */
  async function abonement(clientId: string, visits: number): Promise<void> {
    const terms = {
      counterMode: 'PER_SERVICE',
      price: 100,
      validityValue: 2,
      validityUnit: 'MONTH',
      startMode: 'ON_SALE',
    } as const;
    const template = await db.abonementTemplate.create({
      data: { ...terms, brandId, name: 'Йога' },
    });
    const line = await db.abonementTemplateLine.create({
      data: {
        templateId: template.id,
        title: 'Йога',
        visits,
        sortOrder: 0,
        services: { create: [{ serviceId: yogaId, locationId }] },
      },
    });
    const order = await db.order.create({
      data: {
        number: Math.floor(Math.random() * 1_000_000_000) + 1,
        locationId,
        clientId,
        currency: 'BYN',
        occurredAt: new Date(),
        createdByName: MARK,
        items: {
          create: {
            locationId,
            type: 'ABONEMENT',
            catalogItemId: template.id,
            title: template.name,
            quantity: 1,
            baseUnitPrice: 100,
            listUnitPrice: 100,
            unitPrice: 100,
            lineSubtotal: 100,
            lineTotal: 100,
          },
        },
      },
      include: { items: true },
    });
    const account = await db.loyaltyAccount.create({
      data: {
        brandId,
        type: 'ABONEMENT',
        clientId,
        serialNumber: ++serial,
        name: template.name,
        initialAmount: visits,
        balance: visits,
        currency: 'BYN',
        validUntil: TimeUtils.dateOnly(TimeUtils.addDaysStr(today, 180)),
        timezone: TIMEZONE,
        soldLocationId: locationId,
        orderId: order.id,
        orderItemId: order.items[0].id,
        issuedAt: new Date(),
        abonement: {
          create: {
            ...terms,
            templateId: template.id,
            validFrom: TimeUtils.dateOnly(today),
            freezeMaxTimes: 2,
            freezeMaxDays: 30,
            valueLeft: 0,
          },
        },
        locations: { create: [{ locationId }] },
      },
    });
    await db.abonementCounter.create({
      data: {
        accountId: account.id,
        templateLineId: line.id,
        title: line.title,
        initialVisits: visits,
        balance: visits,
        visitPrice: 25,
        sortOrder: 0,
      },
    });
  }

  it('books the chosen session and the following ones; a repeat makes nothing twice', async () => {
    const { seriesId, sessions } = await openSeries();
    const phone = nextPhone();
    const person = { firstName: 'Вера', lastName: 'Ткач', phone, partySize: 2 };
    const result = await enroll(sessions[1], person);
    expect(result.skipped).toEqual([]);
    expect(result.booked.map((item) => item.sessionId)).toEqual(
      sessions.slice(1).map((session) => session.id),
    );
    const again = await enroll(sessions[1], person);
    expect(again).toEqual(result);
    const { id } = await db.client.findFirstOrThrow({
      where: { brandId, phone },
    });
    const bookings = await bookingsOf(id);
    expect(bookings).toHaveLength(3);
    expect(bookings.every((item) => item.partySize === 2)).toBe(true);
    expect(await db.groupSeriesMember.count({ where: { seriesId } })).toBe(1);
    // Another number of people is another agreement: said, not changed silently.
    await expect(
      enroll(sessions[1], { clientId: id, partySize: 1 }),
    ).rejects.toMatchObject({
      errorCode: 'GROUP_SERIES_MEMBER_EXISTS',
      payload: { partySize: 2 },
    });
    // From an earlier session: the missing one is added.
    const earlier = await enroll(sessions[0], { clientId: id, partySize: 2 });
    expect(earlier.booked).toHaveLength(4);
    expect(await bookingsOf(id)).toHaveLength(4);
  });

  it('skips full sessions, asks first when the chosen one is full, books everywhere when confirmed', async () => {
    const { seriesId, sessions } = await openSeries(2);
    await book(sessions[2].id, 2);
    const clientId = await client();
    const { booked, skipped } = await enroll(sessions[0], { clientId });
    expect(booked).toHaveLength(3);
    expect(skipped).toEqual([
      {
        sessionId: sessions[2].id,
        startAt: sessions[2].startAt,
        reason: 'GROUP_SESSION_FULL',
      },
    ]);
    const other = await client();
    await expect(
      enroll(sessions[2], { clientId: other }),
    ).rejects.toMatchObject({
      errorCode: 'GROUP_SESSION_FULL',
      payload: { seats: 2, taken: 2 },
    });
    expect(await db.groupSeriesMember.count({ where: { seriesId } })).toBe(1);
    const forced = await enroll(sessions[2], {
      clientId: other,
      allowOverbook: true,
    });
    expect(forced.booked).toHaveLength(2);
  });

  it('takes an abonement while it has visits, then the ordinary price', async () => {
    const { sessions } = await openSeries();
    const clientId = await client();
    await abonement(clientId, 3);
    const { booked } = await enroll(sessions[0], { clientId });
    expect(booked.map((item) => item.byAbonement)).toEqual([
      true,
      true,
      true,
      false,
    ]);
    const bookings = await bookingsOf(clientId);
    expect(
      bookings.map((booking) => Number(booking.items[0].chargedPrice)),
    ).toEqual([0, 0, 0, 25]);
  });

  it('new sessions get the members before they open online; leaving stops it', async () => {
    const { seriesId, sessions } = await openSeries(1, true);
    const clientId = await client();
    await enroll(sessions[0], { clientId });
    const generator = app.get(GroupSeriesGenerator);
    const later = new Date(Date.now() + 14 * DAY_MS);
    await generator.extend(locationId, seriesId, later);
    const added = (await sessionsOf(seriesId)).slice(sessions.length);
    expect(added.length).toBeGreaterThan(0);
    expect(added.every((session) => session.openedAt === null)).toBe(true);
    // Two deliveries of one event at once.
    await Promise.all([fill(seriesId, added), fill(seriesId, added)]);
    const filled = (await sessionsOf(seriesId)).slice(sessions.length);
    expect(filled.every((session) => session.openedAt !== null)).toBe(true);
    expect(await bookingsOf(clientId)).toHaveLength(
      sessions.length + added.length,
    );

    const bookings = await bookingsOf(clientId);
    const result = await leave(sessions[1], bookings[1].id);
    expect(result.skipped).toEqual([]);
    expect(result.done).toHaveLength(sessions.length + added.length - 1);
    expect(
      (await bookingsOf(clientId)).filter((item) => item.status !== 'CANCELLED')
        .length,
    ).toBe(1);
    expect(await eventsOf('group-series.left', seriesId)).toHaveLength(1);
    // Again: nothing more to do and nothing is said twice.
    expect(await leave(sessions[1], bookings[1].id)).toEqual({
      done: [],
      skipped: [],
    });
    expect(await eventsOf('group-series.left', seriesId)).toHaveLength(1);
    await generator.extend(
      locationId,
      seriesId,
      new Date(later.getTime() + 7 * DAY_MS),
    );
    const last = (await sessionsOf(seriesId)).at(-1)!;
    expect(last.openedAt).not.toBeNull();
    // Back in the group: booked again, the cancelled bookings do not come in the way.
    const back = await enroll(sessions[1], { clientId });
    expect(back.skipped).toEqual([]);
  });

  it('new weekdays of the series are told to its members', async () => {
    const { seriesId, sessions } = await openSeries();
    const clientId = await client();
    await enroll(sessions[0], { clientId });
    const day = new Date(`${first}T00:00:00Z`).getUTCDay() || 7;
    const { version } = await db.groupSession.findUniqueOrThrow({
      where: { id: sessions[0].id },
    });
    await app.get(GroupSessionUpdateService).update(
      locationId,
      sessions[0].id,
      {
        scope: GroupSessionScope.FOLLOWING,
        weekdays: [day, (day % 7) + 1],
      },
      version,
      actor,
    );
    const changed = await eventsOf('group-series.changed', seriesId);
    expect(changed).toHaveLength(1);
    expect(changed[0].data).toMatchObject({ clientIds: [clientId] });
  });

  it('the abonement ran out on a later session: staff are told once', async () => {
    const { seriesId, sessions } = await openSeries(12, true);
    const clientId = await client();
    await abonement(clientId, sessions.length);
    await enroll(sessions[0], { clientId });
    const weeks = (count: number) =>
      new Date(Date.now() + (7 * count + 1) * DAY_MS);
    const generator = app.get(GroupSeriesGenerator);
    await generator.extend(locationId, seriesId, weeks(4));
    await fill(seriesId, (await sessionsOf(seriesId)).slice(sessions.length));
    const ids = (await bookingsOf(clientId)).map((booking) => booking.id);
    expect(ids.length).toBeGreaterThan(sessions.length + 1);
    const created = await db.domainEvent.findMany({
      where: { brandId, type: 'booking.created', subjectId: { in: ids } },
    });
    const ranOut = created.filter(
      ({ data }) => (data as { abonementRanOut?: true }).abonementRanOut,
    );
    expect(ranOut.map((event) => event.subjectId)).toEqual([
      ids[sessions.length],
    ]);
  });

  it('joining while the generator runs books every session once', async () => {
    const { seriesId, sessions } = await openSeries(12, true);
    const clientId = await client();
    const later = new Date(Date.now() + 14 * DAY_MS);
    await Promise.all([
      enroll(sessions[0], { clientId }),
      app.get(GroupSeriesGenerator).extend(locationId, seriesId, later),
    ]);
    const all = await sessionsOf(seriesId);
    await fill(seriesId, all);
    const bookings = await bookingsOf(clientId);
    expect(bookings.map((booking) => booking.groupSessionId)).toEqual(
      all.map((session) => session.id),
    );
  });

  it('leaving while the members are booked leaves no coming booking', async () => {
    const { seriesId, sessions } = await openSeries(12, true);
    const clientId = await client();
    const { booked } = await enroll(sessions[0], { clientId });
    const later = new Date(Date.now() + 28 * DAY_MS);
    await app.get(GroupSeriesGenerator).extend(locationId, seriesId, later);
    const added = (await sessionsOf(seriesId)).slice(sessions.length);
    await Promise.all([
      fill(seriesId, added),
      leave(sessions[0], booked[0].bookingId),
    ]);
    const left = (await bookingsOf(clientId)).filter(
      (booking) => booking.status !== 'CANCELLED',
    );
    expect(left).toEqual([]);
  });

  it('refuses a session without a series and a client who is not in the group', async () => {
    const { sessions } = await openSeries();
    const single = await book(sessions[0].id, 1);
    await expect(leave(sessions[0], single.id)).rejects.toMatchObject({
      errorCode: 'GROUP_SERIES_MEMBER_LEFT',
    });
    await expect(leave(sessions[1], single.id)).rejects.toMatchObject({
      errorCode: 'BOOKING_NOT_IN_GROUP_SESSION',
    });
    await expect(
      enroll({ ...sessions[0], seriesId: null }, { clientId: await client() }),
    ).rejects.toMatchObject({ errorCode: 'GROUP_SERIES_RULE_INVALID' });
    await expect(
      enroll(sessions[0], { clientId: await client(), partySize: 5 }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_PARTY_NOT_ALLOWED' });
  });

  it('shows everyone in the window of the session', async () => {
    const { sessions } = await openSeries(3);
    await enroll(sessions[0], { clientId: await client(), partySize: 2 });
    await book(sessions[0].id, 1);
    const window = await app.get(GroupSessionWindowService).window(sessions[0]);
    expect(window).toMatchObject({
      serviceTitle: 'Йога',
      seatsPerBooking: 4,
      seatsTaken: 3,
      availability: { seatsLeft: 0 },
      series: { startMinute: 18 * 60 },
    });
    expect(
      window.participants.map(({ booking, payment, permanent }) => [
        booking.partySize,
        payment.amountDue.toFixed(2),
        permanent,
      ]),
    ).toEqual([
      [2, '50.00', true],
      [1, '25.00', false],
    ]);
  });
});
