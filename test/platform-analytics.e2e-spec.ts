import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { BusinessRole, Prisma, UserRole } from '@prisma/client';
import pg from 'pg';
import request from 'supertest';
import { DatabaseService } from '../src/database/database.service.js';
import { BillingDirectoryService } from '../src/modules/billing/directory/services/billing-directory.service.js';
import { AuthService } from '../src/modules/auth/services/auth.service.js';
import { NotificationsService } from '../src/modules/notifications/services/notifications.service.js';
import type { PlatformAnalyticsClientsDto } from '../src/modules/platform-analytics/dto/platform-analytics-clients.dto.js';
import type { PlatformAnalyticsDrillDto } from '../src/modules/platform-analytics/dto/platform-analytics-drill.dto.js';
import type { PlatformAnalyticsGrowthDto } from '../src/modules/platform-analytics/dto/platform-analytics-growth.dto.js';
import type { PlatformAnalyticsMoneyDto } from '../src/modules/platform-analytics/dto/platform-analytics-money.dto.js';
import type { PlatformAnalyticsServicesResponseDto } from '../src/modules/platform-analytics/dto/platform-analytics-services-response.dto.js';
import type { PlatformAnalyticsUsageDto } from '../src/modules/platform-analytics/dto/platform-analytics-usage.dto.js';
import { AnalyticsPeriod } from '../src/modules/platform-analytics/enums/analytics-period.enum.js';
import { AnalyticsClientsService } from '../src/modules/platform-analytics/services/analytics-clients.service.js';
import { AnalyticsGrowthService } from '../src/modules/platform-analytics/services/analytics-growth.service.js';
import { AnalyticsLeadsService } from '../src/modules/platform-analytics/services/analytics-leads.service.js';
import { AnalyticsMoneyService } from '../src/modules/platform-analytics/services/analytics-money.service.js';
import { AnalyticsUsageService } from '../src/modules/platform-analytics/services/analytics-usage.service.js';
import { GlobalExceptionFilter } from '../src/shared/filters/exception.filter.js';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor.js';
import { exceptionFactory } from '../src/shared/validation/exception-factory.js';

/**
 * The analytics of the admin panel over HTTP on a real database, without the cache. The database holds other businesses,
 * so own ones are checked by how much they changed the numbers. All written has a random mark and is deleted.
 */
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
const dateOnly = (days: number) =>
  new Date(ago(days).toISOString().slice(0, 10));

interface Tabs {
  growth: PlatformAnalyticsGrowthDto;
  money: PlatformAnalyticsMoneyDto;
  clients: PlatformAnalyticsClientsDto;
  usage: PlatformAnalyticsUsageDto;
}

describe('platform analytics', () => {
  const mark = `pa2e${randomUUID().slice(0, 8)}`;
  let app: INestApplication;
  let db: DatabaseService;
  let token: string;
  let outsider: string;
  let leftPayment: Awaited<ReturnType<typeof business>>['payment'];
  let before: Tabs;
  let after: Tabs;
  let queriesBefore: Record<string, number>;
  const users: Record<string, string> = {};
  const brands: Record<string, string> = {};

  const call = (path: string, bearer = token) =>
    request(app.getHttpServer())
      .get(`/admin/platform/analytics/${path}`)
      .set('Authorization', `Bearer ${bearer}`);
  const data = async <T>(path: string): Promise<T> =>
    (await call(path).expect(200)).body.responseValue as T;
  const tabs = async (period = '30d'): Promise<Tabs> => ({
    growth: await data(`growth?period=${period}`),
    money: await data(`money?period=${period}`),
    clients: await data(`clients?period=${period}`),
    usage: await data(`usage?period=${period}`),
  });
  const drill = (metric: string, bucket?: string, more = '') =>
    data<PlatformAnalyticsDrillDto>(
      `drill?metric=${metric}${bucket === undefined ? '' : `&bucket=${encodeURIComponent(bucket)}`}${more}`,
    );

  /** Queries of one count of every tab: the least of three, since background jobs of the app ask the database too. */
  async function countQueries(): Promise<Record<string, number>> {
    const services = {
      growth: app.get(AnalyticsGrowthService),
      money: app.get(AnalyticsMoneyService),
      clients: app.get(AnalyticsClientsService),
      usage: app.get(AnalyticsUsageService),
      leads: { snapshot: () => app.get(AnalyticsLeadsService).snapshot() },
    };
    const query = vi.spyOn(pg.Client.prototype, 'query');
    const counts: Record<string, number> = {};
    for (const [tab, service] of Object.entries(services)) {
      const attempts: number[] = [];
      while (attempts.length < 3) {
        query.mockClear();
        await service.snapshot(AnalyticsPeriod.DAYS_90);
        attempts.push(query.mock.calls.length);
      }
      counts[tab] = Math.min(...attempts);
    }
    query.mockRestore();
    return counts;
  }

  async function person(key: string, age: number, over: object = {}) {
    const user = await db.user.create({
      data: {
        firstName: key,
        lastName: mark,
        email: `${mark}-${key}@example.com`,
        createdAt: ago(age),
        emailVerifiedAt: ago(age),
        ...over,
      },
    });
    users[key] = user.id;
  }

  /** A business whose access ends in `endsIn` days; `paid`: it was bought for money. */
  async function business(
    key: string,
    owner: string,
    age: number,
    endsIn: number,
    paid = false,
  ) {
    const brand = await db.brand.create({
      data: { name: `${key} ${mark}`, createdAt: ago(age) },
    });
    const brandId = brand.id;
    brands[key] = brandId;
    await db.brandMembership.create({
      data: { userId: users[owner], brandId, role: BusinessRole.OWNER },
    });
    const location = await db.location.create({
      data: {
        brandId,
        name: 'Центр',
        city: `Город ${mark}`,
        businessType: 'SPA',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      },
    });
    const plan = await db.billingPlan.findFirstOrThrow({
      where: { pricingMode: 'STANDARD' },
    });
    const ends = ago(-endsIn);
    const subscription = await db.subscription.create({
      data: {
        brandId,
        countryCode: 'BY',
        timezone: 'Europe/Minsk',
        trialStartedAt: ago(age),
        trialEndsAt: paid ? ago(age) : ends,
        accessEndsAt: ends,
        ...(paid && {
          planId: plan.id,
          billingPeriod: 'MONTH',
          paidUntil: ends,
        }),
      },
    });
    if (paid)
      await db.subscriptionEvent.create({
        data: {
          subscriptionId: subscription.id,
          brandId,
          type: 'PAYMENT_APPLIED',
          actorRole: 'ADMIN',
          payload: { purpose: 'PLAN', periodEnd: ends.toISOString() },
        },
      });
    const payment = (
      amount: number,
      currency: string,
      over: Partial<Prisma.SubscriptionPaymentUncheckedCreateInput> = {},
    ) =>
      db.subscriptionPayment.create({
        data: {
          subscriptionId: subscription.id,
          brandId,
          purpose: 'PLAN',
          planId: plan.id,
          planName: plan.name,
          billingPeriod: 'MONTH',
          countryCode: 'BY',
          currency,
          amount,
          source: 'MANUAL',
          status: 'PAID',
          paidAt: ago(1),
          confirmedAt: ago(1),
          periodStart: ago(1),
          periodEnd: ago(-20),
          createdByRole: 'ADMIN',
          ...over,
        },
      });
    return { locationId: location.id, payment };
  }

  /** `count` bookings of a service made a day ago. */
  async function bookings(
    locationId: string,
    title: string,
    price: number,
    count: number,
  ) {
    const service = await db.service.create({
      data: {
        performerKind: 'PERSON',
        durationMode: 'FIXED',
        locationId,
        title,
        price,
        durationMinutes: 60,
      },
    });
    const staff = await db.staff.create({
      data: { kind: 'PERSON', locationId, name: 'Анна' },
    });
    const span = { startAt: ago(-1), endAt: ago(-1.1) };
    for (let number = 1; number <= count; number++)
      await db.booking.create({
        data: {
          number,
          locationId,
          ...span,
          channel: 'MANUAL',
          clientFirstName: 'Клиент',
          clientLastName: '',
          createdAt: ago(1),
          items: {
            create: {
              ...span,
              locationId,
              serviceId: service.id,
              staffId: staff.id,
              stage: 0,
              serviceTitle: title,
              serviceDuration: 60,
              basePrice: price,
              staffPrice: price,
              listPrice: price,
              discountTotal: 0,
              chargedPrice: price,
              staffName: 'Анна',
              staffKind: 'PERSON',
            },
          },
        },
      });
  }

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    process.env.CACHE_ENABLED = 'false';
    const { AppModule } = await import('../src/app.module.js');
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(NotificationsService)
      .useValue({ enqueue: vi.fn(), sendSecret: vi.fn(), sendEmail: vi.fn() })
      .compile();
    app = module.createNestApplication();
    app.useGlobalFilters(new GlobalExceptionFilter());
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        exceptionFactory,
      }),
    );
    await app.init();
    db = app.get(DatabaseService);

    const auth = app.get(AuthService);
    await person('admin', 1, { role: UserRole.ADMIN });
    token = await auth.issueShortAccessToken(users.admin, 600);
    before = await tabs();
    queriesBefore = await countQueries();

    await person('old', 60);
    await person('owner', 3, { signUpSource: 'INSTAGRAM' });
    await person('alone', 2, { signUpSource: 'INSTAGRAM' });
    await person('invited', 1, { signUpSource: 'INSTAGRAM' });
    await person('master', 2);
    await person('tester', 1);
    outsider = await auth.issueShortAccessToken(users.owner, 600);

    const paying = await business('paying', 'owner', 3, 20, true);
    await paying.payment(129, 'BYN');
    await paying.payment(1000, 'RUB');
    await paying.payment(0, 'BYN', { source: 'GIFT' });
    await paying.payment(78, 'BYN', {
      status: 'PENDING',
      paidAt: null,
      confirmedAt: null,
      periodStart: null,
      periodEnd: null,
    });
    const left = await business('left', 'old', 59, -20, true);
    leftPayment = left.payment;
    await business('trial', 'old', 50, -15);
    const test = await business('test', 'tester', 1, 20, true);
    await test.payment(500, 'BYN');

    await db.platformBusinessProfile.create({
      data: { brandId: brands.test, isTest: true },
    });
    // Registered by himself, then got a place in a business.
    await db.locationMembership.create({
      data: {
        locationId: paying.locationId,
        userId: users.master,
        role: 'STAFF',
      },
    });
    await db.accessInvitation.create({
      data: {
        brandId: brands.paying,
        issuerId: users.owner,
        acceptedById: users.invited,
        tokenHash: randomUUID(),
        tokenEncrypted: '-',
        createdAt: ago(2),
        expiresAt: ago(-5),
      },
    });
    for (const brandId of [brands.paying, brands.test]) {
      await db.platformActivityDaily.createMany({
        data: [0, 1, 2].map((days) => ({
          brandId,
          day: dateOnly(days),
          bookings: 3,
          online: 3,
          sales: 0,
        })),
      });
      await db.platformFeatureDaily.create({
        data: {
          brandId,
          day: dateOnly(1),
          feature: 'ONLINE_BOOKING',
          uses: 3,
        },
      });
      await db.platformBusinessState.create({
        data: {
          brandId,
          stage: 'WORKING',
          stageSince: ago(1),
          launchedAt: ago(2),
          everWorked: true,
          bookings30: 9,
          computedAt: new Date(),
        },
      });
    }
    await bookings(paying.locationId, `Стрижка ${mark}`, 40, 2);
    await bookings(
      left.locationId,
      `  стрижка,  ${mark.toUpperCase()}!`,
      25,
      1,
    );
    await bookings(test.locationId, `Стрижка ${mark}`, 900, 4);
    after = await tabs();
  }, 300_000);

  afterAll(async () => {
    const brandId = { in: Object.values(brands) };
    if (db) {
      await db.domainEvent.deleteMany({ where: { brandId } });
      await db.booking.deleteMany({ where: { location: { brandId } } });
      await db.location.deleteMany({ where: { brandId } });
      await db.subscriptionPayment.deleteMany({ where: { brandId } });
      await db.brand.deleteMany({ where: { id: brandId } });
      await db.user.deleteMany({ where: { id: { in: Object.values(users) } } });
    }
    await app?.close();
  }, 120_000);

  it.each([
    'growth',
    'money',
    'clients',
    'services',
    'usage',
    'leads?list=OVER_LIMIT',
    'drill?metric=WORKING',
  ])('closes %s to other people', async (path) => {
    await call(path, outsider).expect(403);
  });

  it('counts the growth without test businesses and their people', () => {
    const [a, b] = [before.growth, after.growth];
    expect(b.registrations.current - a.registrations.current).toBe(4);
    expect(b.invited - a.invited).toBe(1);
    expect(b.newBusinesses.current - a.newBusinesses.current).toBe(1);
    expect(b.working.current - a.working.current).toBe(1);
    expect(b.working.previous).toBe(a.working.previous);
    expect(b.businesses - a.businesses).toBe(3);
    expect(b.notRenewed - a.notRenewed).toBe(1);
    expect(
      b.journey.steps.map(({ count }, i) => count - a.journey.steps[i].count),
    ).toEqual([2, 1, 1, 1, 1]);
    expect(b.journey.onTheWay - a.journey.onTheWay).toBe(1);
    expect(b.journey.steps[0].stuck! - a.journey.steps[0].stuck!).toBe(1);
  });

  it('counts the money that came and nothing else', async () => {
    const [a, b] = [before.money, after.money];
    const sum = ({ received }: PlatformAnalyticsMoneyDto, currency: string) =>
      Number(received.find((item) => item.currency === currency)?.total ?? 0);
    expect(sum(b, 'BYN') - sum(a, 'BYN')).toBeCloseTo(129);
    expect(sum(b, 'RUB') - sum(a, 'RUB')).toBeCloseTo(1000);
    const count = ({ received }: PlatformAnalyticsMoneyDto) =>
      received.reduce((all, item) => all + item.count, 0);
    expect(count(b) - count(a)).toBe(2);
    expect(b.paying.current - a.paying.current).toBe(1);
    expect(b.lostCount - a.lostCount).toBe(2);
    expect(b.lost.map(({ business: { id } }) => id)).toEqual(
      expect.arrayContaining([brands.left, brands.trial]),
    );

    // The same money three ways: the total, the months and the list of payments.
    const { payments } = await drill('RECEIVED', undefined, '&pageSize=100');
    expect(payments!.totalPages).toBeLessThanOrEqual(1);
    expect(payments!.items.map(({ brandId }) => brandId)).not.toContain(
      brands.test,
    );
    for (const { currency, total } of b.received) {
      const months = b.months.flatMap(({ received }) =>
        received.filter((item) => item.currency === currency),
      );
      const list = payments!.items.filter((item) => item.currency === currency);
      expect(
        months.reduce((all, item) => all + Number(item.total), 0),
      ).toBeCloseTo(Number(total));
      expect(
        list.reduce((all, item) => all + Number(item.amount), 0),
      ).toBeCloseTo(Number(total));
    }
  });

  it.each(Object.values(AnalyticsPeriod))(
    'opens a list as long as the number, %s',
    async (period) => {
      const { growth, money, clients, usage } = await tabs(period);
      type Case = [metric: string, bucket: string | undefined, count: number];
      const [registered, created, setUp, worked] = growth.journey.steps;
      const cases: Case[] = [
        ['REGISTRATIONS', undefined, growth.registrations.current],
        ...(growth.sources ?? []).map(({ key, count }): Case => [
          'REGISTRATION_SOURCE',
          key,
          count,
        ]),
        ...(growth.methods ?? []).map(({ key, count }): Case => [
          'REGISTRATION_METHOD',
          key,
          count,
        ]),
        ['JOURNEY_NO_BUSINESS', undefined, registered.stuck!],
        ['JOURNEY_NOT_SET_UP', undefined, created.stuck!],
        ['JOURNEY_NOT_WORKING', undefined, setUp.stuck!],
        ['JOURNEY_NOT_PAID', undefined, worked.stuck!],
        ['NEW_BUSINESSES', undefined, growth.newBusinesses.current],
        ['WORKING', undefined, growth.working.current],
        ['NOT_RENEWED', undefined, growth.notRenewed],
        ...growth.weeks
          .slice(-3)
          .flatMap(({ weekStart, working, started, stopped }): Case[] => [
            ['WEEK_WORKING', weekStart, working],
            ['WEEK_STARTED', weekStart, started],
            ['WEEK_STOPPED', weekStart, stopped],
          ]),
        ...[
          ...money.months,
          { month: undefined, received: money.received },
        ].map(({ month, received }): Case => [
          'RECEIVED',
          month,
          received.reduce((sum, { count }) => sum + count, 0),
        ]),
        ['MONTHLY_INCOME', undefined, money.monthlyIncome.businesses],
        ['EXPECTED', undefined, money.expected.businesses],
        ['PAYING', undefined, money.paying.current],
        ...money.plans.map(({ key, paying }): Case => ['PLAN', key, paying]),
        ['LOST', undefined, money.lostCount],
        ...clients.types.map(({ businessType, total }): Case => [
          'BUSINESS_TYPE',
          businessType ?? 'NO_DATA',
          total,
        ]),
        ...(clients.teamSizes ?? []).map(({ key, count }): Case => [
          'TEAM_SIZE',
          key,
          count,
        ]),
        ...(clients.locations ?? []).map(({ key, count }): Case => [
          'LOCATIONS',
          key,
          count,
        ]),
        ...(clients.cities ?? []).map(({ key, count }): Case => [
          'CITY',
          key,
          count,
        ]),
        ...usage.features.map(({ feature, current }): Case => [
          'FEATURE',
          feature,
          current,
        ]),
      ];
      const found: Case[] = [];
      for (const [metric, bucket] of cases) {
        const list = await drill(
          metric,
          bucket,
          `&period=${period}&pageSize=100`,
        );
        const filled = [list.businesses, list.people, list.payments].filter(
          (page) => page !== null,
        );
        expect(filled).toHaveLength(1);
        const [{ items, totalItems }] = filled;
        // Every row is there and once.
        expect(new Set(items.map(({ id }) => id)).size).toBe(
          Math.min(totalItems, 100),
        );
        expect(items.map(({ id }) => id)).not.toContain(brands.test);
        found.push([metric, bucket, totalItems]);
      }
      expect(found).toEqual(cases);

      for (const { list, count } of usage.leads)
        expect(await data(`leads?list=${list}`)).toMatchObject({
          totalItems: count,
        });
      expect(growth.weeks).toHaveLength(15);
      expect(growth.weeks.at(-1)!.working).toBe(growth.working.current);
    },
    120_000,
  );

  it('opens people for registrations, without the test ones', async () => {
    const { kind, people } = await drill('REGISTRATIONS');
    expect(kind).toBe('PEOPLE');
    const ids = people!.items.map(({ id }) => id);
    expect(ids).toEqual(
      expect.arrayContaining([users.owner, users.alone, users.invited]),
    );
    expect(ids).not.toContain(users.tester);
    expect(ids).not.toContain(users.admin);
    const alone = (await drill('JOURNEY_NO_BUSINESS')).people!.items;
    expect(alone.map(({ id }) => id)).toContain(users.alone);
    expect(alone.map(({ id }) => id)).not.toContain(users.owner);
    expect(alone.map(({ id }) => id)).not.toContain(users.master);
    const invited = (await drill('REGISTRATION_SOURCE', 'INVITED')).people!;
    expect(invited.items.map(({ id }) => id)).toContain(users.invited);
  });

  it('asks for the bucket and knows no foreign one', async () => {
    await call('drill?metric=FEATURE').expect(400);
    await call('drill?metric=NOPE').expect(400);
    await call('growth?period=7d').expect(400);
    const { businesses } = await drill('FEATURE', 'NOPE');
    expect(businesses!.totalItems).toBe(0);
  });

  it('joins the spellings of a service of two businesses', async () => {
    const all = async (query = '') => {
      const { items } = await data<PlatformAnalyticsServicesResponseDto>(
        `services?pageSize=100${query}`,
      );
      return items.filter(({ title }) => title.includes(mark));
    };
    const service = {
      title: `Стрижка ${mark}`,
      businesses: 2,
      bookings: 3,
      averagePrice: { currency: 'BYN', amount: '35.00' },
    };
    expect(await all()).toEqual([service]);
    expect(await all('&businessType=SPA')).toEqual([service]);
    expect(await all('&businessType=BARBERSHOP')).toEqual([]);
  });

  it('shows what is used', () => {
    const used = ({ usage }: Tabs) =>
      usage.features.find(({ feature }) => feature === 'ONLINE_BOOKING')!
        .current;
    expect(used(after) - used(before)).toBe(1);
    expect(after.usage.working - before.usage.working).toBe(1);
    expect(after.usage.features.length).toBe(before.usage.features.length);
  });

  it('counts the monthly payments since the last one for a year', async () => {
    const pay = (
      days: number,
      over: Partial<Prisma.SubscriptionPaymentUncheckedCreateInput> = {},
    ) => leftPayment(50, 'BYN', { paidAt: ago(days), ...over });
    await pay(40);
    await pay(30, { billingPeriod: 'YEAR' });
    await pay(20);
    await pay(10);
    await pay(5, { source: 'GIFT', amount: 0 });
    await pay(4, {
      status: 'PENDING',
      paidAt: null,
      periodStart: null,
      periodEnd: null,
    });
    const counts = await app
      .get(BillingDirectoryService)
      .monthlyPaymentCounts([brands.left, brands.trial]);
    expect([...counts]).toEqual([[brands.left, 2]]);
  });

  it('asks the database as many times whatever the number of businesses', async () => {
    expect(await countQueries()).toEqual(queriesBefore);
  });
});
