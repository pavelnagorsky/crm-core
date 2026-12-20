import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { LocationOpennessService } from '../src/modules/booking-channels/services/location-openness.service.js';
import { BookingStaffLoadService } from '../src/modules/bookings/services/booking-staff-load.service.js';
import { CalendarViewFacade } from '../src/modules/calendar/api/calendar-view.facade.js';
import { GroupSessionsFacade } from '../src/modules/group-sessions/group-sessions.facade.js';
import { HoursConflictService } from '../src/modules/occupancy/services/hours-conflict.service.js';
import { OccupancyReadService } from '../src/modules/occupancy/services/occupancy-read.service.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * Who reads the time of group sessions (docs/companies-groups-tech.md, 4.2), on a real PostgreSQL. The spec makes
 * its own brand and removes it in afterAll; the app runs as API only.
 */
const url = process.env.TEST_DATABASE_URL;
const TIMEZONE = 'Europe/Minsk';
const MARK = `e2e-group-reads-${randomUUID().slice(0, 8)}`;

describe.skipIf(!url)('Reads of group sessions on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let locationId: string;
  let yogaId: string;
  let annaId: string;
  let fullId: string;
  let halfId: string;
  let bookingNumber = 0;
  const appRole = process.env.APP_ROLE;
  const day = TimeUtils.addDaysStr(
    TimeUtils.zonedDateStr(new Date(), TIMEZONE),
    5,
  );
  const at = (time: string) =>
    TimeUtils.localToUtc(`${day}T${time}:00`, TIMEZONE);

  const session = (start: string, end: string, seats: number) =>
    db.groupSession.create({
      data: {
        locationId,
        serviceId: yogaId,
        staffId: annaId,
        startAt: at(start),
        endAt: at(end),
        seats,
      },
    });
  const participant = async (groupSessionId: string, partySize: number) => {
    const { startAt, endAt } = await db.groupSession.findUniqueOrThrow({
      where: { id: groupSessionId },
    });
    await db.booking.create({
      data: {
        locationId,
        groupSessionId,
        partySize,
        number: ++bookingNumber,
        channel: 'MANUAL',
        status: 'CONFIRMED',
        clientFirstName: 'Guest',
        clientLastName: '',
        startAt,
        endAt,
        items: {
          create: {
            locationId,
            serviceId: yogaId,
            staffId: annaId,
            staffName: 'Anna',
            staffKind: 'PERSON',
            serviceTitle: 'yoga',
            basePrice: 25,
            staffPrice: 25,
            listPrice: 25 * partySize,
            discountTotal: 0,
            chargedPrice: 25 * partySize,
            serviceDuration: 60,
            people: partySize,
            stage: 0,
            startAt,
            endAt,
          },
        },
      },
    });
  };

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const brand = await db.brand.create({ data: { name: MARK } });
    const location = await db.location.create({
      data: {
        brandId: brand.id,
        name: MARK,
        countryCode: 'BY',
        currency: 'BYN',
        timezone: TIMEZONE,
        features: ['PEOPLE', 'GROUPS'],
      },
    });
    locationId = location.id;
    const yoga = await db.service.create({
      data: {
        locationId,
        title: 'yoga',
        kind: 'GROUP',
        performerKind: 'PERSON',
        durationMode: 'FIXED',
        price: 25,
        durationMinutes: 60,
        groupSeats: 12,
        seatsPerBooking: 4,
      },
    });
    yogaId = yoga.id;
    const anna = await db.staff.create({
      data: { kind: 'PERSON', locationId, name: 'Anna' },
    });
    annaId = anna.id;
    await db.staffService.create({
      data: { kind: 'PERSON', staffId: annaId, serviceId: yogaId },
    });
    fullId = (await session('09:00', '10:00', 4)).id;
    halfId = (await session('19:00', '20:30', 8)).id;
    const cancelled = await session('12:00', '13:00', 8);
    await db.groupSession.update({
      where: { id: cancelled.id },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });
    await participant(fullId, 4);
    await participant(halfId, 1);
    await participant(halfId, 2);
    const { AppModule } = await import('../src/app.module.js');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  }, 300_000);

  afterAll(async () => {
    for (const brand of await db.brand.findMany({ where: { name: MARK } })) {
      const own = { location: { brandId: brand.id } };
      await db.booking.deleteMany({ where: own });
      await db.groupSession.deleteMany({ where: own });
      await db.calendarEvent.deleteMany({ where: own });
      await db.staffService.deleteMany({ where: { staff: own } });
      await db.staff.deleteMany({ where: own });
      await db.service.deleteMany({ where: own });
      await db.location.deleteMany({ where: { brandId: brand.id } });
      await db.brand.delete({ where: { id: brand.id } });
    }
    await app?.close();
    await db.$disconnect();
    vi.restoreAllMocks();
    if (appRole === undefined) delete process.env.APP_ROLE;
    else process.env.APP_ROLE = appRole;
  });

  it('the calendar shows a session as one card with its seats, no card per participant, no cancelled session', async () => {
    const { events, view } = await app
      .get(CalendarViewFacade)
      .getCalendar(locationId, { from: day, to: day });
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      id: fullId,
      entityId: fullId,
      type: 'GROUP_SESSION',
      title: 'yoga',
      staffId: annaId,
      staffName: 'Anna',
      startTime: '09:00',
      endTime: '10:00',
      seats: 4,
      seatsTaken: 4,
      seriesId: null,
      clientName: null,
    });
    expect(events[1]).toMatchObject({ seats: 8, seatsTaken: 3 });
    expect(view.maxTime >= '20:30').toBe(true);
  });

  it('the load is seats taken of all seats; revenue comes from the participants', async () => {
    const { days } = await app
      .get(OccupancyReadService)
      .calendarLoad(locationId, day, day, undefined, new Date(), true);
    expect(days[0]).toMatchObject({
      sessionCount: 2,
      seats: 12,
      seatsTaken: 7,
      loadPercent: 58,
      workMinutes: 150,
      bookingCount: 3,
      servicesTotal: 175,
    });
    expect(days[0].staff[0]).toMatchObject({
      staffId: annaId,
      sessionCount: 2,
      loadPercent: 58,
    });
  });

  it('the least loaded rule counts a session as one visit', async () => {
    const loads = await app
      .get(BookingStaffLoadService)
      .dayLoads(locationId, [annaId], day, day, TIMEZONE);
    expect(loads.get(annaId)?.get(day)).toBe(2);
    expect(
      await app
        .get(BookingStaffLoadService)
        .lastAssignedAt(locationId, [annaId]),
    ).toEqual(new Map());
  });

  it('a block and a closed day name the sessions they cover, not the participants', async () => {
    const block = await app.get(CalendarViewFacade).blockConflicts(locationId, {
      startDateTime: at('08:00').toISOString(),
      endDateTime: at('12:00').toISOString(),
      repeatType: 'NONE',
    });
    expect(block).toMatchObject({
      total: 0,
      sessionTotal: 1,
      sessions: [{ id: fullId, seatsTaken: 4 }],
    });
    const hours = await app.get(HoursConflictService).check(locationId, {
      override: { dateFrom: day, dateTo: day, days: [] },
    });
    expect(hours).toMatchObject({
      total: 0,
      sessionTotal: 2,
      sessions: [
        { groupSessionId: fullId, date: day, start: '09:00', end: '10:00' },
        { groupSessionId: halfId, start: '19:00', end: '20:30' },
      ],
    });
  });

  it('a future session is work: the location can be published without shifts', async () => {
    const blockers = await app
      .get(LocationOpennessService)
      .publishBlockers([locationId]);
    expect(blockers.get(locationId)).not.toBe('NO_SCHEDULE');
  });

  it('a block over a session asks for attention', async () => {
    const sessions = app.get(GroupSessionsFacade);
    expect(await sessions.attention(locationId, TIMEZONE, new Date())).toEqual({
      count: 0,
      first: null,
    });
    await db.calendarEvent.create({
      data: {
        locationId,
        staffId: annaId,
        type: 'BLOCK',
        title: 'Отпуск',
        startDateTime: at('18:00'),
        endDateTime: at('21:00'),
      },
    });
    expect(
      await sessions.attention(locationId, TIMEZONE, new Date()),
    ).toMatchObject({
      count: 1,
      first: { sessionId: halfId, staffName: 'Anna', problem: 'BUSY' },
    });
  });
});
