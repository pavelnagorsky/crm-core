import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { BusinessRole, UserRole } from '@prisma/client';
import pg from 'pg';
import request from 'supertest';
import { DatabaseService } from '../src/database/database.service.js';
import { AuthService } from '../src/modules/auth/services/auth.service.js';
import { NotificationsService } from '../src/modules/notifications/services/notifications.service.js';
import { PlatformBusinessProfilesService } from '../src/modules/platform-businesses/services/platform-business-profiles.service.js';
import { PlatformBusinessRowsService } from '../src/modules/platform-businesses/services/platform-business-rows.service.js';
import { NotRenewingResetSubscriber } from '../src/modules/platform-businesses/subscribers/not-renewing-reset.subscriber.js';
import { GlobalExceptionFilter } from '../src/shared/filters/exception.filter.js';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor.js';
import { exceptionFactory } from '../src/shared/validation/exception-factory.js';

/**
 * Businesses and «Обзор» of the admin panel over HTTP on a real database. Everything written belongs to throwaway
 * businesses with a random mark; no letter leaves: the notifications are a stub.
 */
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);

interface Line {
  subjectId: string;
  reason: string;
  also: string[];
}

describe('platform businesses and overview', () => {
  const mark = `pb2e${randomUUID().slice(0, 8)}`;
  const phone = `+37533${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
  let app: INestApplication;
  let db: DatabaseService;
  let token: string;
  let outsider: string;
  const users: string[] = [];
  const brands: Record<string, string> = {};
  let paymentNumber: number;

  const call = (
    method: 'get' | 'put' | 'patch' | 'delete',
    path: string,
    bearer = token,
  ) =>
    request(app.getHttpServer())
      [method](`/admin/platform/${path}`)
      .set('Authorization', `Bearer ${bearer}`);
  const data = async <T>(path: string): Promise<T> =>
    (await call('get', path).expect(200)).body.responseValue as T;
  const lineOf = async (brandId: string): Promise<Line | undefined> => {
    const board = await data<{ today: Line[]; watch: Line[] }>('attention');
    return [...board.today, ...board.watch].find(
      ({ subjectId }) => subjectId === brandId,
    );
  };

  async function person(role?: UserRole) {
    const user = await db.user.create({
      data: {
        firstName: 'Вера',
        lastName: mark,
        email: `${mark}-${users.length}@example.com`,
        phone: role ? null : phone,
        role,
        emailVerifiedAt: new Date(),
      },
    });
    users.push(user.id);
    return user.id;
  }

  /** A business created `age` days ago whose trial ends in `endsIn` days. */
  async function business(
    key: string,
    ownerId: string,
    age: number,
    endsIn: number,
  ) {
    const brand = await db.brand.create({
      data: { name: `${key} ${mark}`, createdAt: ago(age) },
    });
    brands[key] = brand.id;
    await db.brandMembership.create({
      data: { userId: ownerId, brandId: brand.id, role: BusinessRole.OWNER },
    });
    await db.location.create({
      data: {
        brandId: brand.id,
        name: 'Центр',
        city: `Город ${mark}`,
        businessType: 'SPA',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      },
    });
    return db.subscription.create({
      data: {
        brandId: brand.id,
        countryCode: 'BY',
        timezone: 'Europe/Minsk',
        trialStartedAt: ago(age),
        trialEndsAt: ago(-endsIn),
        accessEndsAt: ago(-endsIn),
      },
    });
  }

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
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

    const adminId = await person(UserRole.ADMIN);
    const ownerId = await person();
    const auth = app.get(AuthService);
    token = await auth.issueShortAccessToken(adminId, 600);
    outsider = await auth.issueShortAccessToken(ownerId, 600);

    await business('new', ownerId, 5, 25);
    await business('ending', ownerId, 40, 3);
    const asking = await business('asking', ownerId, 40, 20);
    const payment = await db.subscriptionPayment.create({
      data: {
        subscriptionId: asking.id,
        brandId: asking.brandId,
        purpose: 'AI_CLIENT_BOOKING',
        addonDialogs: 500,
        addonKind: 'PERIOD',
        countryCode: 'BY',
        currency: 'BYN',
        amount: 69,
        source: 'MANUAL',
        createdByRole: 'OWNER',
        expiresAt: ago(-5),
      },
    });
    paymentNumber = payment.number;
    await business('trialing', ownerId, 40, 20);
    await db.platformActivityDaily.createMany({
      data: [1, 2, 3].map((days) => ({
        brandId: brands.trialing,
        day: new Date(ago(days).toISOString().slice(0, 10)),
        bookings: 2,
        online: 0,
        sales: 0,
      })),
    });
    await db.platformBusinessState.create({
      data: {
        brandId: brands.trialing,
        stage: 'WORKING',
        stageSince: ago(1),
        bookings30: 6,
        computedAt: new Date(),
      },
    });
  }, 300_000);

  afterAll(async () => {
    const brandId = { in: Object.values(brands) };
    if (db) {
      await db.platformSnooze.deleteMany({ where: { subjectId: brandId } });
      await db.domainEvent.deleteMany({ where: { brandId } });
      await db.location.deleteMany({ where: { brandId } });
      await db.subscriptionPayment.deleteMany({ where: { brandId } });
      await db.brand.deleteMany({ where: { id: brandId } });
      await db.user.deleteMany({ where: { id: { in: users } } });
    }
    await app?.close();
  }, 120_000);

  it.each([
    'businesses',
    'businesses/counts',
    'attention',
    'attention/snoozed',
    'kpis',
    'expiring',
    'badges',
    'search?q=test',
  ])('closes %s to other people', async (path) => {
    await call('get', path, outsider).expect(403);
  });

  it('finds by the phone of the owner and counts the tabs the same way', async () => {
    const query = `search=${encodeURIComponent(phone.replace('+375', '80'))}`;
    const list = await data<{ items: { id: string }[]; totalItems: number }>(
      `businesses?${query}&page=1&pageSize=25`,
    );
    expect(list.items.map(({ id }) => id).sort()).toEqual(
      Object.values(brands).sort(),
    );
    expect(await data(`businesses/counts?${query}`)).toMatchObject({
      all: 4,
      notLaunched: 3,
      starting: 0,
      working: 1,
      quiet: 0,
    });
    const working = await data<{ items: { id: string }[] }>(
      `businesses?${query}&stage=WORKING&page=1&pageSize=25`,
    );
    expect(working.items).toMatchObject([{ id: brands.trialing }]);
  });

  it('shows the card', async () => {
    expect(await data(`businesses/${brands.asking}`)).toMatchObject({
      primaryAction: 'SEND_DETAILS',
      subscriptionMark: 'TRIAL',
      contact: { kind: 'OWNER', value: phone },
      locations: [{ isBookingOpen: expect.any(Boolean) }],
      subscription: { pendingPayments: [{ amount: '69.00' }] },
    });
    expect(await data(`businesses/${brands.trialing}/members`)).toMatchObject([
      {
        roles: [{ role: 'OWNER', locationName: null }],
        joinedAt: expect.any(String),
      },
    ]);
    const weeks = await data<{ bookings: number }[]>(
      `businesses/${brands.trialing}/activity?weeks=2`,
    );
    expect(weeks.reduce((sum, week) => sum + week.bookings, 0)).toBe(6);
    await call('get', `businesses/${randomUUID()}`).expect(404);
  });

  it('the number of queries does not grow with the number of businesses', async () => {
    const rows = app.get(PlatformBusinessRowsService, { strict: false });
    const query = vi.spyOn(pg.Client.prototype, 'query');
    const count = async (ids: string[]) => {
      query.mockClear();
      await rows.load(ids);
      return query.mock.calls.length;
    };
    await count(Object.values(brands));
    const one = await count([brands.new]);
    expect(one).toBeGreaterThan(0);
    expect(await count(Object.values(brands))).toBe(one);
    query.mockRestore();
  });

  it('says what each business needs', async () => {
    expect(await lineOf(brands.new)).toMatchObject({ reason: 'NOT_LAUNCHED' });
    expect(await lineOf(brands.ending)).toMatchObject({
      reason: 'ACCESS_ENDING',
    });
    expect(await lineOf(brands.asking)).toMatchObject({
      reason: 'PAYMENT_REQUESTED',
    });
    expect(await lineOf(brands.trialing)).toBeUndefined();
  });

  it('puts a reason off, but not past the end of access', async () => {
    const { accessEndsAt } = await db.subscription.findUniqueOrThrow({
      where: { brandId: brands.ending },
    });
    const line = { subjectId: brands.ending, reason: 'ACCESS_ENDING' };
    const subject = { ...line, marker: accessEndsAt.toISOString() };
    const { body } = await call('put', 'attention/snooze')
      .send({ ...subject, until: ago(-60).toISOString() })
      .expect(200);
    expect(body.responseValue.until).toBe(accessEndsAt.toISOString());
    expect(await lineOf(brands.ending)).toBeUndefined();

    await db.subscription.update({
      where: { brandId: brands.ending },
      data: { accessEndsAt: ago(-4) },
    });
    expect(await lineOf(brands.ending)).toMatchObject(line);

    await call('put', 'attention/snooze')
      .send({
        subjectId: brands.asking,
        reason: 'PAYMENT_REQUESTED',
        marker: 'any',
        until: ago(-1).toISOString(),
      })
      .expect(409);
  });

  it('leaves a test business out and still finds it by name', async () => {
    await call('patch', `businesses/${brands.new}/profile`)
      .send({ isTest: true, heardFrom: ' Коллега ' })
      .expect(204);
    expect(await lineOf(brands.new)).toBeUndefined();
    expect(await data(`businesses/${brands.new}`)).toMatchObject({
      isTest: true,
      heardFrom: 'Коллега',
    });
    const found = await data<{ businesses: { id: string }[] }>(
      `search?q=${encodeURIComponent(`new ${mark}`)}`,
    );
    expect(found.businesses).toMatchObject([{ id: brands.new }]);
  });

  it('finds a payment by its number', async () => {
    const number = `KL-${String(paymentNumber).padStart(6, '0')}`;
    expect(await data(`search?q=${number}`)).toMatchObject({
      payments: [{ displayNumber: number, brandId: brands.asking }],
    });
  });

  it('forgets «Не продлевает» only when the payment came after the mark', async () => {
    const path = `businesses/${brands.ending}/not-renewing`;
    await call('put', path).send({ reason: 'EXPENSIVE' }).expect(204);
    expect(await lineOf(brands.ending)).toBeUndefined();
    const subscriber = new NotRenewingResetSubscriber(
      app.get(PlatformBusinessProfilesService),
    );
    const paid = (occurredAt: Date, purpose: string) =>
      subscriber.onPaymentReceived({
        brandId: brands.ending,
        occurredAt: occurredAt.toISOString(),
        data: { purpose },
      } as never);
    const isMarked = async () =>
      (
        await data<{ notRenewingAt: string | null }>(
          `businesses/${brands.ending}`,
        )
      ).notRenewingAt !== null;

    await paid(ago(1), 'PLAN');
    await paid(ago(-1), 'AI_CLIENT_BOOKING');
    expect(await isMarked()).toBe(true);
    await paid(ago(-1), 'PLAN');
    expect(await isMarked()).toBe(false);
  });

  it('answers the numbers of «Обзор»', async () => {
    const kpis = await data<{ working: { current: number } }>('kpis');
    expect(kpis.working.current).toBeGreaterThanOrEqual(1);
    const expiring = await data<{ items: { business: { id: string } }[] }>(
      'expiring?days=30',
    );
    const ids = expiring.items.map(({ business: { id } }) => id);
    expect(ids).toContain(brands.trialing);
    expect(ids).not.toContain(brands.asking);
    expect(await data('badges')).toMatchObject({
      pendingPayments: expect.any(Number),
      failedEmails: expect.any(Number),
    });
  });
});
