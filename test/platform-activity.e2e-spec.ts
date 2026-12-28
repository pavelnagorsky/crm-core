import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { EnrollInSeriesDto } from '../src/modules/bookings/dto/enroll-in-series.dto.js';
import { GroupSeriesEnrollmentService } from '../src/modules/bookings/services/write/group-series-enrollment.service.js';
import { GroupSeriesFillService } from '../src/modules/bookings/services/write/group-series-fill.service.js';
import { GroupSeriesGenerator } from '../src/modules/group-sessions/services/write/group-series-generator.service.js';
import { GroupSessionCreateService } from '../src/modules/group-sessions/services/write/group-session-create.service.js';
import { PlatformActivityFacade } from '../src/modules/platform-activity/platform-activity.facade.js';
import { PlatformActivityRefreshService } from '../src/modules/platform-activity/services/platform-activity-refresh.service.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * Platform activity on PostgreSQL (docs/admin-panel-tech-plan.md in crm-frontend, 4.3). The spec makes its own
 * brands, computes only them and removes them in afterAll.
 */
const url = process.env.TEST_DATABASE_URL;
const MARK = `e2e-platform-${randomUUID().slice(0, 8)}`;
const actor = { id: randomUUID(), name: MARK, role: AuditActorRole.OWNER };
const DAY_MS = 86_400_000;

describe.skipIf(!url)('Platform activity on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let refresh: PlatformActivityRefreshService;
  let numbers = 0;
  const appRole = process.env.APP_ROLE;
  const today = TimeUtils.dateOnlyStr(new Date());
  const daysAgo = (days: number) => TimeUtils.addDaysStr(today, -days);
  const at = (day: string, time: string) => new Date(`${day}T${time}:00Z`);
  const brandIds: string[] = [];

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { AppModule } = await import('../src/app.module.js');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    refresh = app.get(PlatformActivityRefreshService);
  }, 300_000);

  afterAll(async () => {
    for (const brand of await db.brand.findMany({
      where: { name: { startsWith: MARK } },
    }))
      await cleanup(brand.id);
    await app?.close();
    await db.$disconnect();
    vi.restoreAllMocks();
    if (appRole === undefined) delete process.env.APP_ROLE;
    else process.env.APP_ROLE = appRole;
  }, 120_000);

  async function cleanup(brandId: string): Promise<void> {
    const location = { brandId };
    await db.$transaction(
      async (tx) => {
        const order = { location };
        await tx.domainEvent.deleteMany({ where: { brandId } });
        await tx.auditLog.deleteMany({ where: { brandId } });
        await tx.payment.deleteMany({ where: { order } });
        await tx.paymentOperation.deleteMany({ where: { order } });
        await tx.orderOperation.deleteMany({ where: { order } });
        await tx.smsMessage.deleteMany({ where: { location } });
        await tx.inventoryDocument.deleteMany({ where: { location } });
        await tx.booking.deleteMany({ where: { location } });
        await tx.loyaltyAccount.deleteMany({ where: { brandId } });
        await tx.order.deleteMany({ where: { location } });
        await tx.groupSession.deleteMany({ where: { location } });
        await tx.groupSeries.deleteMany({ where: { location } });
        await tx.client.deleteMany({ where: { brandId } });
        await tx.location.deleteMany({ where: { brandId } });
        await tx.brand.delete({ where: { id: brandId } });
      },
      { timeout: 60_000 },
    );
  }

  async function business(timezone = 'Europe/Minsk') {
    const brand = await db.brand.create({
      data: { name: `${MARK}-${brandIds.length}` },
    });
    brandIds.push(brand.id);
    const location = await db.location.create({
      data: {
        brandId: brand.id,
        name: MARK,
        countryCode: 'BY',
        currency: 'BYN',
        timezone,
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
    return {
      brandId: brand.id,
      locationId: location.id,
      createdAt: brand.createdAt,
    };
  }

  const booking = (
    locationId: string,
    createdAt: Date,
    data: Partial<Prisma.BookingUncheckedCreateInput> = {},
  ) =>
    db.booking.create({
      data: {
        number: ++numbers,
        locationId,
        startAt: createdAt,
        endAt: new Date(createdAt.getTime() + 3_600_000),
        channel: 'MANUAL',
        createdByUserId: actor.id,
        clientFirstName: 'Клиент',
        clientLastName: '',
        createdAt,
        ...data,
      },
    });

  const sale = (locationId: string, createdAt: Date, bookingId?: string) =>
    db.order.create({
      data: {
        number: ++numbers,
        locationId,
        bookingId,
        currency: 'BYN',
        occurredAt: createdAt,
        createdByName: MARK,
        createdAt,
      },
    });

  const activity = async (brandId: string) =>
    (
      await db.platformActivityDaily.findMany({
        where: { brandId },
        orderBy: { day: 'asc' },
      })
    ).map(({ day, bookings, online, sales }) => ({
      day: TimeUtils.dateOnlyStr(day),
      bookings,
      online,
      sales,
    }));

  const features = async (brandId: string) =>
    (
      await db.platformFeatureDaily.findMany({
        where: { brandId },
        orderBy: [{ feature: 'asc' }, { day: 'asc' }],
      })
    ).map((row) => ({
      feature: row.feature,
      day: TimeUtils.dateOnlyStr(row.day),
      uses: row.uses,
    }));

  const state = (brandId: string) =>
    db.platformBusinessState.findUniqueOrThrow({ where: { brandId } });

  const snapshot = async (brandId: string) => {
    const { computedAt: _computedAt, ...rest } = await state(brandId);
    return {
      activity: await activity(brandId),
      features: await features(brandId),
      state: rest,
    };
  };

  it('a day with a clock change is 25 hours long', async () => {
    const { brandId, locationId } = await business('Europe/Warsaw');
    // The clock goes back on 2026-10-25: midnight is at 22:00 UTC before it and at 23:00 UTC after it.
    for (const time of ['24T21:59', '24T22:00', '25T22:59', '25T23:00'])
      await booking(locationId, new Date(`2026-10-${time}:00Z`));
    await refresh.backfill(new Date(), [brandId]);
    expect(
      (await activity(brandId)).map(({ day, bookings }) => [day, bookings]),
    ).toEqual([
      ['2026-10-24', 1],
      ['2026-10-25', 2],
      ['2026-10-26', 1],
    ]);
  });

  it('counts a day in the zone of the location, and the days sum up to the bookings', async () => {
    const minsk = await business('Europe/Minsk');
    const almaty = await business('Asia/Almaty');
    const day = daysAgo(40);
    const next = daysAgo(39);
    for (const { locationId } of [minsk, almaty]) {
      // 23:59 and 00:00 in Minsk; 01:59 and 02:00 of the next day in Almaty.
      await booking(locationId, at(day, '20:59'));
      await booking(locationId, at(day, '21:00'), { channel: 'PUBLIC_PAGE' });
      await booking(locationId, at(day, '12:00'), {
        channel: 'BOT',
        deletedAt: new Date(),
        status: 'CANCELLED',
      });
      // Midnight in Almaty (UTC+5), still the evening in Minsk.
      await booking(locationId, at(day, '19:00'));
      const visit = await booking(locationId, at(day, '10:00'));
      await sale(locationId, at(day, '10:00'), visit.id);
      await sale(locationId, at(day, '20:30'));
    }

    await refresh.backfill(new Date(), [minsk.brandId, almaty.brandId]);

    expect(await activity(minsk.brandId)).toEqual([
      { day, bookings: 4, online: 1, sales: 1 },
      { day: next, bookings: 1, online: 1, sales: 0 },
    ]);
    expect(await activity(almaty.brandId)).toEqual([
      { day, bookings: 2, online: 1, sales: 0 },
      { day: next, bookings: 3, online: 1, sales: 1 },
    ]);
    for (const { brandId, locationId } of [minsk, almaty]) {
      const total = (await activity(brandId)).reduce(
        (s, d) => s + d.bookings,
        0,
      );
      expect(total).toBe(await db.booking.count({ where: { locationId } }));
    }
    expect(await state(minsk.brandId)).toMatchObject({
      stage: 'QUIET',
      everWorked: false,
      stageSince: at(daysAgo(24), '12:00'),
      firstActivityAt: at(day, '12:00'),
      launchedAt: at(day, '12:00'),
      lastActivityAt: at(next, '12:00'),
      bookings30: 0,
    });
  });

  it('a rerun changes nothing; a voided sale and an emptied day are removed', async () => {
    const { brandId, locationId } = await business();
    const now = new Date();
    const order = await sale(locationId, now);
    for (const days of [2, 1, 0])
      for (let i = 0; i < 2; i++)
        await booking(locationId, new Date(now.getTime() - days * DAY_MS));
    await db.locationLaunch.create({
      data: { locationId, launchedAt: new Date(now.getTime() - 20 * DAY_MS) },
    });

    await refresh.hourly(now, [brandId]);
    await refresh.nightly(now, [brandId]);
    const first = await snapshot(brandId);
    expect(first.state).toMatchObject({
      stage: 'WORKING',
      everWorked: true,
      bookings30: 6,
      sales30: 1,
      launchedAt: new Date(now.getTime() - 20 * DAY_MS),
    });
    expect(first.features).toEqual([
      {
        feature: 'SALES',
        day: TimeUtils.zonedDateStr(now, 'Europe/Minsk'),
        uses: 1,
      },
    ]);

    await refresh.hourly(new Date(), [brandId]);
    await refresh.nightly(new Date(), [brandId]);
    expect(await snapshot(brandId)).toEqual(first);

    await db.order.update({
      where: { id: order.id },
      data: { status: 'VOIDED', voidedAt: new Date() },
    });
    await db.booking.deleteMany({ where: { locationId } });
    const later = new Date();
    await refresh.hourly(later, [brandId]);
    await refresh.nightly(later, [brandId]);
    expect(await activity(brandId)).toEqual([]);
    expect(await features(brandId)).toEqual([]);
    // It has worked, so it is quiet now; the cron keeps `everWorked`, the recompute derives it anew.
    expect(await state(brandId)).toMatchObject({
      stage: 'QUIET',
      stageSince: later,
      everWorked: true,
    });
    await refresh.backfill(new Date(), [brandId]);
    expect(await state(brandId)).toMatchObject({
      stage: 'STARTING',
      everWorked: false,
    });
  });

  it('collects the features and keeps the days a source has dropped', async () => {
    const { brandId, locationId } = await business();
    const day = daysAgo(1);
    const noon = at(day, '09:00');
    const room = await db.staff.create({
      data: { kind: 'RESOURCE', locationId, name: 'Зал' },
    });
    const service = await db.service.create({
      data: {
        performerKind: 'RESOURCE',
        durationMode: 'FIXED',
        locationId,
        title: 'Аренда',
        price: 10,
        durationMinutes: 60,
      },
    });
    await booking(locationId, noon, {
      channel: 'WIDGET',
      items: {
        create: {
          locationId,
          serviceId: service.id,
          staffId: room.id,
          staffKind: 'RESOURCE',
          stage: 0,
          startAt: noon,
          endAt: new Date(noon.getTime() + 3_600_000),
          serviceTitle: 'Аренда',
          serviceDuration: 60,
          basePrice: 10,
          staffPrice: 10,
          listPrice: 10,
          discountTotal: 0,
          chargedPrice: 10,
          staffName: 'Зал',
        },
      },
    });
    await db.smsMessage.create({
      data: {
        locationId,
        phone: '+375290000000',
        kind: 'TEST',
        text: 'Тест',
        segments: 1,
        provider: 'ROCKET_SMS',
        status: 'SENT',
        sendAt: noon,
        sentAt: noon,
      },
    });
    await db.inventoryDocument.create({
      data: {
        locationId,
        number: 1,
        type: 'RECEIPT',
        status: 'POSTED',
        occurredAt: noon,
        postedAt: noon,
        createdByName: MARK,
      },
    });
    await db.payrollPeriod.create({
      data: {
        locationId,
        startDate: at(daysAgo(30), '00:00'),
        endDate: at(day, '00:00'),
        currency: 'BYN',
        status: 'APPROVED',
        approvedAt: noon,
      },
    });
    const order = await db.order.create({
      data: {
        number: ++numbers,
        locationId,
        currency: 'BYN',
        occurredAt: noon,
        createdByName: MARK,
        // The sale of the certificate is not what this test counts.
        status: 'VOIDED',
        items: {
          create: {
            locationId,
            type: 'CERTIFICATE',
            catalogItemId: randomUUID(),
            title: 'Сертификат',
            quantity: 1,
            baseUnitPrice: 50,
            listUnitPrice: 50,
            unitPrice: 50,
            lineSubtotal: 50,
            lineTotal: 50,
          },
        },
      },
      include: { items: true },
    });
    await db.loyaltyAccount.create({
      data: {
        brandId,
        type: 'CERTIFICATE',
        code: randomUUID().slice(0, 7),
        publicToken: randomUUID().slice(0, 16),
        validUntil: at(daysAgo(-90), '00:00'),
        terms: '',
        forServices: true,
        forProducts: false,
        allLocations: true,
        serialNumber: 1,
        balance: 50,
        currency: 'BYN',
        soldLocationId: locationId,
        issuedAt: noon,
        name: 'Сертификат',
        initialAmount: 50,
        timezone: 'Europe/Minsk',
        orderId: order.id,
        orderItemId: order.items[0].id,
      },
    });
    await db.mailingCampaign.create({
      data: {
        brandId,
        authorName: MARK,
        filters: {},
        text: 'Ждём вас',
        status: 'SENT',
        sentAt: noon,
      },
    });
    await db.aiUsageDaily.create({
      data: {
        day: at(day, '00:00'),
        brandId,
        clientName: MARK,
        tool: 'bookings',
        calls: 4,
        errors: 0,
      },
    });
    const dropped = { brandId, feature: 'SMS', uses: 7 } as const;
    await db.platformFeatureDaily.create({
      data: { ...dropped, day: at(daysAgo(400), '00:00') },
    });

    await refresh.backfill(new Date(), [brandId]);

    expect(await features(brandId)).toEqual([
      { feature: 'ONLINE_BOOKING', day, uses: 1 },
      { feature: 'SMS', day: daysAgo(400), uses: 7 },
      { feature: 'SMS', day, uses: 1 },
      { feature: 'CERTIFICATES', day, uses: 1 },
      { feature: 'MAILINGS', day, uses: 1 },
      { feature: 'INVENTORY', day, uses: 1 },
      { feature: 'PAYROLL', day, uses: 1 },
      { feature: 'RENTAL', day, uses: 1 },
      { feature: 'AI_AGENT', day, uses: 4 },
    ]);
    const facade = app.get(PlatformActivityFacade);
    expect(await facade.recentFeatureUse(brandId)).toHaveLength(8);
    expect((await facade.states([brandId])).get(brandId)?.stage).toBe(
      'STARTING',
    );
    const weeks = await facade.weeklyByBrand(brandId, 2);
    expect(weeks.reduce((sum, week) => sum + week.bookings, 0)).toBe(1);
  });

  it('leaves a business without anything not launched since it appeared', async () => {
    const { brandId, createdAt } = await business();
    await refresh.backfill(new Date(), [brandId]);
    expect(await state(brandId)).toMatchObject({
      stage: 'NOT_LAUNCHED',
      stageSince: createdAt,
      launchedAt: null,
      firstActivityAt: null,
    });
  });

  it('counts a place the series fill booked on the day of the class, once it took place', async () => {
    const { brandId, locationId } = await business();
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
    const trainer = await db.staff.create({
      data: { kind: 'PERSON', locationId, name: 'Тренер' },
    });
    await db.staffService.create({
      data: { kind: 'PERSON', staffId: trainer.id, serviceId: yoga.id },
    });
    const first = daysAgo(-2);
    const { seriesId } = await app.get(GroupSessionCreateService).create(
      locationId,
      {
        serviceId: yoga.id,
        staffId: trainer.id,
        startAt: TimeUtils.localToUtc(
          `${first}T18:00:00`,
          'Europe/Minsk',
        ).toISOString(),
        seats: 12,
        repeat: {
          weekdays: [new Date(`${first}T00:00:00Z`).getUTCDay() || 7],
          until: null,
        },
      },
      actor,
    );
    const sessions = () =>
      db.groupSession.findMany({
        where: { seriesId: seriesId! },
        orderBy: { startAt: 'asc' },
      });
    const initial = await sessions();
    await app
      .get(GroupSeriesEnrollmentService)
      .enroll(
        initial[0],
        { firstName: 'Вера', phone: '+375290061999' } as EnrollInSeriesDto,
        actor,
      );
    const enrolled = await db.booking.count({ where: { locationId } });
    await app
      .get(GroupSeriesGenerator)
      .extend(locationId, seriesId!, new Date(Date.now() + 28 * DAY_MS));
    const added = (await sessions()).slice(initial.length);
    await app.get(GroupSeriesFillService).fill(
      seriesId!,
      added.map((session) => session.id),
    );
    const system = await db.booking.findMany({
      where: { locationId, createdByUserId: null },
      orderBy: { startAt: 'asc' },
    });
    expect(system.length).toBeGreaterThanOrEqual(3);
    expect(system).toHaveLength(added.length);
    expect(system[0]).toMatchObject({
      channel: 'MANUAL',
      createdByStaffId: null,
      groupSessionId: added[0].id,
    });

    // Only what a person booked counts while the classes are ahead.
    await refresh.backfill(new Date(), [brandId]);
    const total = async () =>
      (await activity(brandId)).reduce((sum, day) => sum + day.bookings, 0);
    expect(await total()).toBe(enrolled);

    // Two of the filled classes have passed; one of the two places was cancelled.
    const classDay = daysAgo(1);
    const passed = {
      startAt: at(classDay, '09:00'),
      endAt: at(classDay, '10:00'),
    };
    await db.booking.update({ where: { id: system[0].id }, data: passed });
    await db.booking.update({
      where: { id: system[1].id },
      data: { ...passed, status: 'CANCELLED' },
    });
    await refresh.hourly(new Date(), [brandId]);
    expect(
      (await activity(brandId)).find((day) => day.day === classDay),
    ).toEqual({ day: classDay, bookings: 1, online: 0, sales: 0 });
    expect(await total()).toBe(enrolled + 1);
    await refresh.nightly(new Date(), [brandId]);
    expect(
      (await features(brandId)).filter(
        (row) => row.feature === 'GROUP_CLASSES',
      ),
    ).toEqual([{ feature: 'GROUP_CLASSES', day: classDay, uses: 1 }]);
  });
});
