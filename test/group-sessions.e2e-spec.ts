import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { GroupSeriesGenerator } from '../src/modules/group-sessions/services/write/group-series-generator.service.js';
import { GroupSessionCreateService } from '../src/modules/group-sessions/services/write/group-session-create.service.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * Group sessions against a real PostgreSQL. The spec makes its own brand and removes it in
 * afterAll; the app runs as API only.
 */
const url = process.env.TEST_DATABASE_URL;
const TIMEZONE = 'Europe/Minsk';
const MARK = `e2e-groups-${randomUUID().slice(0, 8)}`;
const actor = { name: MARK, role: AuditActorRole.OWNER };

describe.skipIf(!url)('Group sessions on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let creation: GroupSessionCreateService;
  let generator: GroupSeriesGenerator;
  let locationId: string;
  let yogaId: string;
  let massageId: string;
  const appRole = process.env.APP_ROLE;
  const today = TimeUtils.zonedDateStr(new Date(), TIMEZONE);
  const day = (offset: number) => TimeUtils.addDaysStr(today, offset);
  const at = (date: string, time: string) =>
    TimeUtils.localToUtc(`${date}T${time}:00`, TIMEZONE);
  const weekday = (date: string) => {
    const [year, month, d] = date.split('-').map(Number);
    return TimeUtils.isoWeekday(year, month, d);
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
        title: 'yoga',
        kind: 'GROUP',
        groupSeats: 12,
        seatsPerBooking: 4,
      },
    });
    yogaId = yoga.id;
    const massage = await db.service.create({
      data: { ...service, title: 'massage' },
    });
    massageId = massage.id;
    const { AppModule } = await import('../src/app.module.js');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    creation = app.get(GroupSessionCreateService);
    generator = app.get(GroupSeriesGenerator);
  }, 300_000);

  afterAll(async () => {
    for (const brand of await db.brand.findMany({ where: { name: MARK } })) {
      const own = { location: { brandId: brand.id } };
      await db.groupSession.deleteMany({ where: own });
      await db.groupSeries.deleteMany({ where: own });
      await db.domainEvent.deleteMany({ where: { brandId: brand.id } });
      await db.auditLog.deleteMany({ where: { brandId: brand.id } });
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

  /** Each test has its own trainer: their time never meets. */
  const trainer = async (serviceIds = [yogaId, massageId]) => {
    const staff = await db.staff.create({
      data: {
        kind: 'PERSON',
        locationId,
        name: `trainer ${randomUUID().slice(0, 4)}`,
      },
    });
    await db.staffService.createMany({
      data: serviceIds.map((serviceId) => ({
        kind: 'PERSON',
        staffId: staff.id,
        serviceId,
      })),
    });
    return staff.id;
  };

  it('creates one session with the length and seats of the service and journals it', async () => {
    const staffId = await trainer();
    const startAt = at(day(3), '19:00');
    const { sessions, seriesId } = await creation.create(
      locationId,
      { serviceId: yogaId, staffId, startAt: startAt.toISOString() },
      actor,
    );
    expect(seriesId).toBeNull();
    expect(sessions).toHaveLength(1);
    const saved = await db.groupSession.findUniqueOrThrow({
      where: { id: sessions[0].id },
    });
    expect(saved).toMatchObject({
      startAt,
      endAt: at(day(3), '20:00'),
      seats: 12,
      version: 1,
      seriesDate: null,
    });
    expect(saved.openedAt).not.toBeNull();
    expect(
      await db.auditLog.count({
        where: { entityId: saved.id, eventType: 'GROUP_SESSION_CREATED' },
      }),
    ).toBe(1);
  });

  it('creates a series for 12 weeks; the generator adds each later day once, a cancelled day never again', async () => {
    const staffId = await trainer();
    const { sessions, seriesId } = await creation.create(
      locationId,
      {
        serviceId: yogaId,
        staffId,
        startAt: at(today, '23:00').toISOString(),
        durationMinutes: 45,
        seats: 8,
        repeat: { weekdays: [weekday(today)] },
      },
      actor,
    );
    expect(sessions).toHaveLength(13);
    expect(sessions.every((session) => session.seats === 8)).toBe(true);
    await db.groupSession.update({
      where: { id: sessions[12].id },
      data: { status: 'CANCELLED' },
    });
    const later = new Date(Date.now() + 14 * 86_400_000);
    const runs = await Promise.all([
      generator.extend(locationId, seriesId!, later),
      generator.extend(locationId, seriesId!, later),
    ]);
    expect(runs.sort()).toEqual([0, 2]);
    expect(await generator.extend(locationId, seriesId!, later)).toBe(0);
    const all = await db.groupSession.findMany({ where: { seriesId } });
    expect(all).toHaveLength(15);
    expect(all.filter((item) => item.status === 'CANCELLED')).toHaveLength(1);
    expect(
      all.every(
        (item) => TimeUtils.dateToMinutes(item.startAt, TIMEZONE) === 23 * 60,
      ),
    ).toBe(true);
  });

  it('never runs past the last day of a series', async () => {
    const staffId = await trainer();
    const first = day(1);
    const { sessions, seriesId } = await creation.create(
      locationId,
      {
        serviceId: yogaId,
        staffId,
        startAt: at(first, '08:00').toISOString(),
        repeat: { weekdays: [weekday(first)], until: day(15) },
      },
      actor,
    );
    expect(sessions).toHaveLength(3);
    const later = new Date(Date.now() + 60 * 86_400_000);
    expect(await generator.extend(locationId, seriesId!, later)).toBe(0);
  });

  it('answers with every busy date and creates nothing', async () => {
    const staffId = await trainer();
    const first = day(2);
    await db.calendarEvent.create({
      data: {
        locationId,
        staffId,
        type: 'BLOCK',
        repeatType: 'NONE',
        title: 'Отпуск',
        startDateTime: at(day(9), '10:00'),
        endDateTime: at(day(9), '18:00'),
      },
    });
    await creation.create(
      locationId,
      {
        serviceId: yogaId,
        staffId,
        startAt: at(day(16), '14:30').toISOString(),
      },
      actor,
    );
    await expect(
      creation.create(
        locationId,
        {
          serviceId: yogaId,
          staffId,
          startAt: at(first, '15:00').toISOString(),
          repeat: { weekdays: [weekday(first)], until: day(16) },
        },
        actor,
      ),
    ).rejects.toMatchObject({
      errorCode: 'GROUP_SESSION_STAFF_BUSY',
      payload: {
        conflicts: [
          { date: day(9), reason: 'BLOCK', label: 'Отпуск' },
          { date: day(16), reason: 'GROUP_SESSION', label: 'yoga' },
        ],
      },
    });
    expect(await db.groupSeries.count({ where: { staffId } })).toBe(0);
  });

  it('lets only one of two sessions at the same time in', async () => {
    const staffId = await trainer();
    const dto = {
      serviceId: yogaId,
      staffId,
      startAt: at(day(4), '12:00').toISOString(),
    };
    const results = await Promise.allSettled([
      creation.create(locationId, dto, actor),
      creation.create(locationId, dto, actor),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(await db.groupSession.count({ where: { staffId } })).toBe(1);
  });

  it('refuses a wrong service, trainer or rule', async () => {
    const staffId = await trainer([massageId]);
    const startAt = at(day(5), '12:00').toISOString();
    const create = (dto: object) =>
      creation.create(
        locationId,
        { serviceId: yogaId, staffId, startAt, ...dto },
        actor,
      );
    await expect(create({ serviceId: massageId })).rejects.toMatchObject({
      errorCode: 'GROUP_SESSION_SERVICE_NOT_GROUP',
    });
    await expect(create({})).rejects.toMatchObject({
      errorCode: 'GROUP_SESSION_STAFF_NO_SERVICE',
    });
    await expect(
      create({
        staffId: await trainer(),
        repeat: { weekdays: [1], until: day(4) },
      }),
    ).rejects.toMatchObject({ errorCode: 'GROUP_SERIES_RULE_INVALID' });
  });
});
