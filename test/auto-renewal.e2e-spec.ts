import { randomBytes, randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { BusinessRole, UserRole } from '@prisma/client';
import request from 'supertest';
import { DatabaseService } from '../src/database/database.service.js';
import { AuthService } from '../src/modules/auth/services/auth.service.js';
import { BillingDirectoryService } from '../src/modules/billing/directory/services/billing-directory.service.js';
import { PaymentReconcileCron } from '../src/modules/billing/jobs/services/payment-reconcile.cron.js';
import { SubscriptionNoticesCron } from '../src/modules/billing/jobs/services/subscription-notices.cron.js';
import { ONLINE_PROVIDERS } from '../src/modules/billing/payments/online/constants/online-providers.token.js';
import { OnlineOutcome } from '../src/modules/billing/payments/online/enums/online-outcome.enum.js';
import { ProviderOperationService } from '../src/modules/billing/payments/online/services/provider-operation.service.js';
import { SettlementService } from '../src/modules/billing/payments/online/services/settlement.service.js';
import { FakeOnlineProvider } from '../src/modules/billing/payments/online/testing/fake-online-provider.js';
import { RenewalConsentService } from '../src/modules/billing/payments/renewals/services/renewal-consent.service.js';
import { RenewalRunService } from '../src/modules/billing/renewals/services/renewal-run.service.js';
import { BillingSettingsService } from '../src/modules/billing/settings/services/billing-settings.service.js';
import { SubscriptionNoticeService } from '../src/modules/billing/subscriptions/services/subscription-notice.service.js';
import { PrivateObjectsService } from '../src/modules/files/services/private-objects.service.js';
import { NotificationsService } from '../src/modules/notifications/services/notifications.service.js';
import { GlobalExceptionFilter } from '../src/shared/filters/exception.filter.js';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';
import { exceptionFactory } from '../src/shared/validation/exception-factory.js';

/**
 * Auto-renewal from the button of the owner to the next paid month, over HTTP and the job, on a real database with a
 * provider in memory. The days pass in the arguments of the job. Everything written belongs to throwaway businesses.
 */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const inMs = (ms: number) => new Date(Date.now() + ms);
const plus = (date: Date | string, ms: number) =>
  new Date(new Date(date).getTime() + ms);

const VERSION = { consentVersion: '2026-12-30' };

interface View {
  enabled: boolean;
  nextChargeAt: string | null;
  amount: string;
  problem: string | null;
}

describe('auto-renewal', () => {
  const mark = `ren${randomUUID().slice(0, 8)}`;
  const provider = new FakeOnlineProvider();
  /** Another shop, which takes over the sales in one of the tests. */
  const newShop = new FakeOnlineProvider('new-shop');
  const brands: string[] = [];
  const users: string[] = [];
  let app: INestApplication;
  let db: DatabaseService;
  let owner: string;
  let ownerId: string;
  let admin: string;
  let job: RenewalRunService;
  let checks: PaymentReconcileCron;
  let reminders: SubscriptionNoticesCron;
  let prices: Record<string, string>;

  const http = () => request(app.getHttpServer());

  async function person(role?: UserRole): Promise<string> {
    const { id } = await db.user.create({
      data: {
        firstName: 'Вера',
        lastName: mark,
        email: `${mark}-${users.length}@example.com`,
        role,
        emailVerifiedAt: new Date(),
      },
    });
    users.push(id);
    return id;
  }

  /** A business on its trial, which ends in ten days. */
  async function business(): Promise<string> {
    const { id } = await db.brand.create({ data: { name: `Салон ${mark}` } });
    brands.push(id);
    const trialEndsAt = TimeUtils.addDaysInTz(new Date(), 10, 'Europe/Minsk');
    await db.brandMembership.create({
      data: { userId: ownerId, brandId: id, role: BusinessRole.OWNER },
    });
    await db.subscription.create({
      data: {
        brandId: id,
        countryCode: 'BY',
        timezone: 'Europe/Minsk',
        trialStartedAt: inMs(-20 * DAY),
        trialEndsAt,
        accessEndsAt: trialEndsAt,
      },
    });
    return id;
  }

  const call = (
    method: 'get' | 'post' | 'put' | 'delete',
    path: string,
    body: object = {},
    token = owner,
  ) => http()[method](path).set('Authorization', `Bearer ${token}`).send(body);

  const at = (brandId: string, path = '') =>
    `/brands/${brandId}/subscription${path}`;

  const ask = (brandId: string, over: object = {}, token = owner) =>
    call(
      'post',
      at(brandId, '/payments'),
      {
        planCode: 'master',
        billingPeriod: 'MONTH',
        expectedAmount: prices.master,
        way: 'ONLINE',
        renewal: { ...VERSION, expectedAmount: prices.master },
        ...over,
      },
      token,
    );

  async function payAsked(response: request.Response): Promise<string> {
    expect(response.status).toBe(201);
    const { payment, nextAction } = response.body.responseValue;
    provider.pay({ ref: nextAction.fields.ref, expiresAt: inMs(HOUR) }, 'good');
    return payment.id as string;
  }

  async function pay(brandId: string, over: object = {}): Promise<string> {
    const id = await payAsked(await ask(brandId, over));
    await call('post', at(brandId, `/payments/${id}/check`)).expect(200);
    expect(await paymentOf(id)).toMatchObject({ status: 'PAID' });
    return id;
  }

  /** Paid by «Оплатить с автопродлением». */
  async function renewing(over: object = {}): Promise<string> {
    const brandId = await business();
    await pay(brandId, over);
    return brandId;
  }

  /** A month of the AI by «Оплатить с автопродлением». Returns the quote it was paid by. */
  async function buyAi(brandId: string, dialogs: number) {
    const choice = { dialogs, billingPeriod: 'MONTH' };
    const base = `/brands/${brandId}/client-bot/ai`;
    const { body } = await call('post', `${base}/quote`, choice).expect(200);
    const quote = body.responseValue;
    expect(quote.renewal).toMatchObject({ amount: expect.any(String) });
    const id = await payAsked(
      await call('post', `${base}/payments`, {
        ...choice,
        expectedAmount: quote.amount,
        way: 'ONLINE',
        renewal: { ...VERSION, expectedAmount: quote.renewal.amount },
      }),
    );
    await call('post', at(brandId, `/payments/${id}/check`)).expect(200);
    return quote;
  }

  const paymentOf = (id: string) =>
    db.subscriptionPayment.findUniqueOrThrow({ where: { id } });
  const details = async (brandId: string) =>
    (await call('get', at(brandId)).expect(200)).body.responseValue as {
      autoRenewal: View | null;
      card: { last4: string } | null;
      paidUntil: string;
    };
  const paidUntil = async (brandId: string) =>
    (await db.subscription.findUniqueOrThrow({ where: { brandId } }))
      .paidUntil!;
  const consents = (brandId: string) =>
    db.renewalConsent.findMany({
      where: { subscription: { brandId } },
      orderBy: { createdAt: 'asc' },
    });
  const cards = (brandId: string) =>
    db.savedCard.findMany({ where: { subscription: { brandId } } });
  /** Made by the job, the oldest first. */
  const charges = (brandId: string) =>
    db.subscriptionPayment.findMany({
      where: { brandId, createdByRole: 'SYSTEM' },
      orderBy: { createdAt: 'asc' },
    });
  const events = async (brandId: string, type: string) =>
    (
      await db.domainEvent.findMany({
        where: { brandId, type },
        orderBy: { occurredAt: 'asc' },
      })
    ).map(({ data }) => data as Record<string, unknown>);
  const notices = async (brandId: string) =>
    (await events(brandId, 'billing.subscription-notice-due')).map(
      ({ kind }) => kind,
    );

  /** Three days before the charge the owners hear about it. Returns the moment of the charge. */
  async function announced(brandId: string): Promise<Date> {
    await job.run(new Date());
    const { autoRenewal } = await details(brandId);
    const chargeAt = new Date(autoRenewal!.nextChargeAt!);
    await job.run(plus(chargeAt, -3 * DAY + MINUTE));
    return chargeAt;
  }

  beforeAll(async () => {
    newShop.sells = false;
    process.env.APP_ROLE = 'api';
    process.env.API_PUBLIC_URL = 'https://api.example.test';
    process.env.SAVED_CARDS_KEY = randomBytes(32).toString('hex');
    const { AppModule } = await import('../src/app.module.js');
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ONLINE_PROVIDERS)
      .useValue([newShop, provider])
      .overrideProvider(NotificationsService)
      .useValue({ enqueue: vi.fn(), sendSecret: vi.fn(), sendEmail: vi.fn() })
      .overrideProvider(PrivateObjectsService)
      .useValue({ save: vi.fn(), sign: vi.fn(), delete: vi.fn() })
      .compile();
    app = module.createNestApplication({ rawBody: true });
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
    job = app.get(RenewalRunService);
    checks = new PaymentReconcileCron(
      app.get(ProviderOperationService),
      app.get(SettlementService),
    );
    reminders = new SubscriptionNoticesCron(
      app.get(BillingSettingsService),
      app.get(SubscriptionNoticeService),
      app.get(RenewalConsentService),
    );
    ownerId = await person();
    const auth = app.get(AuthService);
    owner = await auth.issueShortAccessToken(ownerId, 3600);
    admin = await auth.issueShortAccessToken(
      await person(UserRole.ADMIN),
      3600,
    );
    const rows = await db.billingPlanPrice.findMany({
      where: {
        countryCode: 'BY',
        billingPeriod: 'MONTH',
        effectiveFrom: { lte: new Date() },
      },
      include: { plan: { select: { code: true } } },
      orderBy: { effectiveFrom: 'asc' },
    });
    prices = Object.fromEntries(
      rows.map(({ plan, amount }) => [plan.code, amount.toFixed(2)]),
    );
  }, 300_000);

  afterEach(async () => {
    provider.hearAgain();
    provider.chargeOutcome = OnlineOutcome.SUCCEEDED;
    provider.sells = true;
    newShop.sells = false;
    // The job goes over every business: the ones of the tests before are of no use to it.
    await db.savedCard.updateMany({
      where: { subscription: { brandId: { in: brands } }, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: 'OWNER', token: null },
    });
    await db.renewalConsent.updateMany({
      where: { subscription: { brandId: { in: brands } }, disabledAt: null },
      data: {
        disabledAt: new Date(),
        disableReason: 'OWNER',
        nextChargeAt: null,
      },
    });
    await db.providerOperation.updateMany({
      where: { payment: { brandId: { in: brands } } },
      data: { nextCheckAt: null },
    });
  });

  afterAll(async () => {
    const brandId = { in: brands };
    if (db) {
      const payment = { brandId };
      await db.paymentRefund.deleteMany({ where: { payment } });
      await db.subscriptionPeriod.deleteMany({ where: { payment } });
      await db.providerTransaction.deleteMany({ where: { payment } });
      await db.providerOperation.deleteMany({ where: { payment } });
      await db.aiAddonPeriod.deleteMany({ where: { brandId } });
      await db.renewalAttempt.deleteMany({ where: { payment } });
      await db.renewalConsent.deleteMany({
        where: { subscription: { brandId } },
      });
      await db.subscriptionPayment.deleteMany({ where: { brandId } });
      await db.paymentLink.deleteMany({ where: { brandId } });
      await db.domainEvent.deleteMany({ where: { brandId } });
      await db.brand.deleteMany({ where: { id: brandId } });
      await db.user.deleteMany({ where: { id: { in: users } } });
    }
    await app?.close();
  }, 120_000);

  describe('the consent', () => {
    it('works from the moment the payment is applied, the card is kept closed', async () => {
      const brandId = await business();
      const response = await ask(brandId);
      expect(await consents(brandId)).toMatchObject([
        { activatedAt: null, userId: ownerId, consentVersion: '2026-12-30' },
      ]);
      expect((await details(brandId)).autoRenewal).toBeNull();

      const id = await payAsked(response);
      await call('post', at(brandId, `/payments/${id}/check`)).expect(200);

      const { autoRenewal, card } = await details(brandId);
      expect(card).toMatchObject({ last4: '4242' });
      expect(autoRenewal).toMatchObject({
        enabled: true,
        amount: prices.master,
        problem: null,
      });
      // 10:00 in Minsk on the last paid day.
      const end = await paidUntil(brandId);
      expect(new Date(autoRenewal!.nextChargeAt!)).toEqual(
        plus(end, -14 * HOUR),
      );
      const [saved] = await cards(brandId);
      expect(JSON.stringify(saved)).not.toContain('card-');
    });

    it.each([
      ['MONTH', false],
      ['YEAR', true],
    ])(
      'paid once for a %s: the quote says whether auto-renewal is switched off',
      async (billingPeriod, stopsRenewal) => {
        const brandId = await renewing();
        const { body } = await call(
          'get',
          at(
            brandId,
            `/payment-quote?planCode=master&billingPeriod=${billingPeriod}`,
          ),
        ).expect(200);
        expect(body.responseValue).toMatchObject({ stopsRenewal });
      },
    );

    it.each([
      ['the same pack', 150, 'MONTH', false],
      ['another term', 150, 'YEAR', true],
      ['a bigger pack', 500, 'MONTH', false],
    ])(
      'AI paid once, %s: the quote says whether auto-renewal is switched off',
      async (_, dialogs, billingPeriod, stopsRenewal) => {
        const brandId = await renewing();
        await buyAi(brandId, 150);
        const { body } = await call(
          'post',
          `/brands/${brandId}/client-bot/ai/quote`,
          { dialogs, billingPeriod },
        ).expect(200);
        expect(body.responseValue).toMatchObject({ stopsRenewal });
      },
    );

    it('the quote says what will be charged and when', async () => {
      const brandId = await business();
      const { body } = await call(
        'get',
        at(brandId, '/payment-quote?planCode=master&billingPeriod=MONTH'),
      ).expect(200);
      expect(body.responseValue.renewal).toMatchObject({
        amount: prices.master,
        nextChargeAt: expect.any(String),
      });
    });

    it('is refused for a request to the manager, for another sum and from somebody who is not an owner', async () => {
      const brandId = await business();
      const manual = await ask(brandId, { way: 'MANUAL' });
      expect(manual.status).toBe(409);
      expect(JSON.stringify(manual.body)).toContain('RENEWAL_NOT_AVAILABLE');
      const wrong = await ask(brandId, {
        renewal: { ...VERSION, expectedAmount: '1.00' },
      });
      expect(wrong.status).toBe(409);
      expect(JSON.stringify(wrong.body)).toContain('PAYMENT_QUOTE_CHANGED');
      const stranger = await app
        .get(AuthService)
        .issueShortAccessToken(await person(), 3600);
      expect((await ask(brandId, {}, stranger)).status).toBe(403);
      expect(await db.subscriptionPayment.count({ where: { brandId } })).toBe(
        0,
      );
    });

    it('no card is kept without it', async () => {
      const brandId = await renewing({ renewal: undefined });
      expect(await cards(brandId)).toEqual([]);
      const { autoRenewal, card } = await details(brandId);
      expect([autoRenewal, card]).toEqual([null, null]);
      const response = await call('put', at(brandId, '/auto-renewal/PLAN'), {
        ...VERSION,
        expectedAmount: prices.master,
      });
      expect(response.status).toBe(409);
      expect(JSON.stringify(response.body)).toContain('RENEWAL_NO_CARD');
    });

    it('two payments at once leave one', async () => {
      const brandId = await renewing();
      await pay(brandId);
      const working = (await consents(brandId)).filter(
        ({ activatedAt, disabledAt }) => activatedAt && !disabledAt,
      );
      expect(working).toHaveLength(1);
      expect(
        (await cards(brandId)).filter(({ revokedAt }) => !revokedAt),
      ).toHaveLength(1);
    });
  });

  describe('the charge', () => {
    it('comes after the letter, once, and moves the end by a month; then everything repeats', async () => {
      const brandId = await renewing();
      const before = await paidUntil(brandId);
      const chargeAt = await announced(brandId);
      expect(await notices(brandId)).toEqual(['RENEWAL_UPCOMING']);
      await job.run(plus(chargeAt, -MINUTE));
      expect(await charges(brandId)).toEqual([]);

      await Promise.all([
        job.run(plus(chargeAt, MINUTE)),
        job.run(plus(chargeAt, MINUTE)),
      ]);
      await job.run(plus(chargeAt, 2 * MINUTE));

      expect(await charges(brandId)).toMatchObject([
        { status: 'PAID', source: 'ONLINE', planName: expect.any(String) },
      ]);
      const after = await paidUntil(brandId);
      expect(after.getTime() - before.getTime()).toBeGreaterThan(27 * DAY);
      expect(after.getTime() - before.getTime()).toBeLessThan(32 * DAY);
      const next = await announced(brandId);
      expect(next).toEqual(plus(after, -14 * HOUR));
      await job.run(plus(next, MINUTE));
      expect(await charges(brandId)).toHaveLength(2);
      expect(await notices(brandId)).toEqual([
        'RENEWAL_UPCOMING',
        'RENEWAL_UPCOMING',
      ]);
    });

    it('nobody was told in time: told now, charged a day later', async () => {
      const brandId = await renewing();
      const chargeAt = new Date(
        (await details(brandId)).autoRenewal!.nextChargeAt!,
      );
      const late = plus(chargeAt, 5 * MINUTE);
      await job.run(late);
      expect(await charges(brandId)).toEqual([]);
      expect(await notices(brandId)).toEqual(['RENEWAL_UPCOMING']);
      await job.run(plus(late, 23 * HOUR));
      expect(await charges(brandId)).toEqual([]);
      await job.run(plus(late, 25 * HOUR));
      expect(await charges(brandId)).toMatchObject([{ status: 'PAID' }]);
    });

    it('the usual reminders are silent while it works and speak when it does not', async () => {
      const brandId = await renewing();
      const chargeAt = await announced(brandId);
      const dayBefore = plus(await paidUntil(brandId), -13 * HOUR);
      await reminders.sendNotices(plus(chargeAt, -30 * MINUTE));
      expect(await notices(brandId)).toEqual(['RENEWAL_UPCOMING']);
      const states = async () =>
        (await call('get', '/users/me/subscription-states').expect(200)).body
          .responseValue as { brandId: string; isRenewalExpected: boolean }[];
      const mine = (list: Awaited<ReturnType<typeof states>>) =>
        list.find((item) => item.brandId === brandId);
      expect(mine(await states())).toMatchObject({ isRenewalExpected: true });
      await db.renewalConsent.updateMany({
        where: { subscription: { brandId } },
        data: { problem: 'NOT_SOLD', nextChargeAt: null },
      });
      expect(mine(await states())).toMatchObject({ isRenewalExpected: false });
      await reminders.sendNotices(dayBefore);
      expect(await notices(brandId)).toEqual([
        'RENEWAL_UPCOMING',
        'PERIOD_ENDING',
      ]);
    });

    it('refused: a letter, two more tries, a letter, then it waits for the owner', async () => {
      const brandId = await renewing();
      const chargeAt = await announced(brandId);
      provider.chargeOutcome = OnlineOutcome.DECLINED;
      // The answer of the provider is written down with the real time: the days of the tries are counted from it.
      await job.run(plus(chargeAt, MINUTE));
      expect(await charges(brandId)).toMatchObject([
        { status: 'FAILED', failureReason: 'INSUFFICIENT_FUNDS' },
      ]);
      expect((await notices(brandId)).at(-1)).toBe('RENEWAL_FAILED');
      const retryAt = new Date(
        (await details(brandId)).autoRenewal!.nextChargeAt!,
      );
      expect(retryAt).toEqual(plus(chargeAt, DAY));
      await job.run(plus(retryAt, -MINUTE));
      expect(await charges(brandId)).toHaveLength(1);
      await job.run(plus(retryAt, MINUTE));
      expect(await charges(brandId)).toHaveLength(2);
      expect((await consents(brandId))[0].problem).toBeNull();
      await job.run(plus(chargeAt, 3 * DAY + MINUTE));
      await job.run(plus(chargeAt, 10 * DAY));
      expect(await charges(brandId)).toHaveLength(3);
      expect((await consents(brandId))[0].problem).not.toBeNull();
      // About the first refusal and about the last one.
      expect(
        (await notices(brandId)).filter((kind) => kind === 'RENEWAL_FAILED'),
      ).toHaveLength(2);
    });

    it('refused, then the second try goes through', async () => {
      const brandId = await renewing();
      const before = await paidUntil(brandId);
      const chargeAt = await announced(brandId);
      provider.chargeOutcome = OnlineOutcome.DECLINED;
      await job.run(plus(chargeAt, MINUTE));
      provider.chargeOutcome = OnlineOutcome.SUCCEEDED;
      await job.run(plus(chargeAt, DAY + MINUTE));
      expect(await charges(brandId)).toMatchObject([
        { status: 'FAILED' },
        { status: 'PAID' },
      ]);
      expect((await paidUntil(brandId)).getTime()).toBeGreaterThan(
        plus(before, 27 * DAY).getTime(),
      );
    });

    it('the bank wants the owner to confirm: no more tries, the owner pays on a page', async () => {
      const brandId = await renewing();
      const chargeAt = await announced(brandId);
      provider.chargeOutcome = OnlineOutcome.ACTION_REQUIRED;
      await job.run(plus(chargeAt, MINUTE));
      expect((await details(brandId)).autoRenewal).toMatchObject({
        nextChargeAt: null,
        problem: 'CHARGE_FAILED',
      });
      await job.run(plus(chargeAt, DAY + HOUR));
      expect(await charges(brandId)).toHaveLength(1);
      await pay(brandId);
      expect((await details(brandId)).autoRenewal).toMatchObject({
        problem: null,
        enabled: true,
      });
    });

    it('the answer is lost: found by the job, taken once', async () => {
      const brandId = await renewing();
      const chargeAt = await announced(brandId);
      const taken = provider.moved('payment');
      provider.loseNextAnswer();
      await job.run(plus(chargeAt, MINUTE));
      expect(await charges(brandId)).toMatchObject([{ status: 'PENDING' }]);
      // While it is not known how it ended nobody pays for the second time.
      expect((await ask(brandId)).status).toBe(409);
      await job.run(plus(chargeAt, 30 * MINUTE));
      await checks.reconcile(plus(chargeAt, 30 * MINUTE));
      expect(await charges(brandId)).toMatchObject([{ status: 'PAID' }]);
      expect(provider.moved('payment')).toBe(taken + 1);
    });

    it('the provider never heard of it: sent again after an hour, once', async () => {
      const brandId = await renewing();
      const chargeAt = await announced(brandId);
      const taken = provider.moved('payment');
      provider.goSilent();
      await job.run(plus(chargeAt, MINUTE));
      provider.hearAgain();
      await checks.reconcile(plus(chargeAt, 30 * MINUTE));
      expect(provider.moved('payment')).toBe(taken);
      await checks.reconcile(plus(chargeAt, 2 * HOUR));
      expect(provider.moved('payment')).toBe(taken + 1);
      expect(await charges(brandId)).toMatchObject([{ status: 'PAID' }]);
      await checks.reconcile(plus(chargeAt, 4 * HOUR));
      expect(provider.moved('payment')).toBe(taken + 1);
    });

    it.each([
      [
        'switched off, the card is still kept for the AI',
        (brandId: string) =>
          db.renewalConsent.updateMany({
            where: { subscription: { brandId } },
            data: { disabledAt: new Date(), disableReason: 'OWNER' },
          }),
      ],
      [
        'the business is suspended',
        (brandId: string) =>
          db.subscription.update({
            where: { brandId },
            data: { suspendedAt: new Date() },
          }),
      ],
      [
        'the days were given for free',
        async (brandId: string) =>
          db.subscription.update({
            where: { brandId },
            data: { accessEndsAt: plus(await paidUntil(brandId), 30 * DAY) },
          }),
      ],
    ])(
      'the provider never heard of it, and meanwhile %s: not sent again',
      async (_, change) => {
        const brandId = await renewing();
        const chargeAt = await announced(brandId);
        const taken = provider.moved('payment');
        provider.goSilent();
        await job.run(plus(chargeAt, MINUTE));
        provider.hearAgain();
        await change(brandId);
        await checks.reconcile(plus(chargeAt, 2 * HOUR));
        await checks.reconcile(plus(chargeAt, 30 * HOUR));
        expect(provider.moved('payment')).toBe(taken);
      },
    );

    it('nobody knows how it ended: a new consent does not charge until we know', async () => {
      const brandId = await renewing();
      const chargeAt = await announced(brandId);
      const taken = provider.moved('payment');
      provider.loseNextAnswer();
      await job.run(plus(chargeAt, MINUTE));
      provider.goSilent();
      await checks.reconcile(plus(chargeAt, 26 * HOUR));
      await checks.reconcile(plus(chargeAt, 26 * HOUR + MINUTE));
      expect(
        (await notices(brandId)).filter((kind) => kind === 'RENEWAL_UNKNOWN'),
      ).toHaveLength(1);
      expect((await details(brandId)).autoRenewal).toMatchObject({
        problem: 'CHARGE_UNKNOWN',
        billingPeriod: 'MONTH',
      });
      await call('put', at(brandId, '/auto-renewal/PLAN'), {
        ...VERSION,
        expectedAmount: prices.master,
      }).expect(200);
      provider.hearAgain();
      await job.run(plus(chargeAt, 27 * HOUR));
      await job.run(plus(chargeAt, 52 * HOUR));
      expect(provider.moved('payment')).toBe(taken + 1);
      expect(await charges(brandId)).toHaveLength(1);
      // Nor is a charge promised.
      expect((await notices(brandId)).at(-1)).toBe('RENEWAL_UNKNOWN');
    });

    it('never heard of, and meanwhile the card is replaced: the next try goes to the new one', async () => {
      const brandId = await renewing();
      const chargeAt = await announced(brandId);
      provider.goSilent();
      await job.run(plus(chargeAt, MINUTE));
      provider.hearAgain();
      await buyAi(brandId, 150);
      const [old, fresh] = await db.savedCard.findMany({
        where: { subscription: { brandId } },
        orderBy: { createdAt: 'asc' },
      });
      expect(old.revokedAt).not.toBeNull();
      await checks.reconcile(plus(chargeAt, 2 * HOUR));
      expect(await charges(brandId)).toMatchObject([{ status: 'FAILED' }]);
      await job.run(plus(chargeAt, DAY + MINUTE));
      const [, second] = await charges(brandId);
      expect(second).toMatchObject({ status: 'PAID', purpose: 'PLAN' });
      expect(
        await db.renewalAttempt.findUniqueOrThrow({
          where: { paymentId: second.id },
        }),
      ).toMatchObject({ cardId: fresh.id });
    });

    it('seen on its way, then lost by the search: not charged again by itself', async () => {
      const brandId = await renewing();
      const chargeAt = await announced(brandId);
      provider.chargeOutcome = OnlineOutcome.PENDING;
      await job.run(plus(chargeAt, MINUTE));
      await checks.reconcile(plus(chargeAt, 26 * HOUR));
      expect(await charges(brandId)).toMatchObject([{ status: 'EXPIRED' }]);
      provider.forget();
      provider.chargeOutcome = OnlineOutcome.SUCCEEDED;
      await checks.reconcile(plus(chargeAt, 40 * HOUR));
      // The refusal came after we had stopped waiting: the history and the block of auto-renewal say the same.
      expect(await charges(brandId)).toMatchObject([{ status: 'FAILED' }]);
      expect((await details(brandId)).autoRenewal).toMatchObject({
        problem: 'CHARGE_FAILED',
      });
      await job.run(plus(chargeAt, 41 * HOUR));
      expect(await charges(brandId)).toHaveLength(1);
    });

    it('the sales go to another shop: the old one still charges its cards', async () => {
      const brandId = await renewing();
      provider.sells = false;
      newShop.sells = true;
      expect((await details(brandId)).autoRenewal).toMatchObject({
        problem: null,
      });
      const chargeAt = await announced(brandId);
      await job.run(plus(chargeAt, MINUTE));
      expect(await charges(brandId)).toMatchObject([
        { status: 'PAID', providerAccount: 'fake-shop' },
      ]);
    });

    it('its provider is gone: the owner sees it and cannot switch it on', async () => {
      const brandId = await renewing();
      await db.savedCard.updateMany({
        where: { subscription: { brandId } },
        data: { providerAccount: 'gone' },
      });
      await job.run(new Date());
      expect((await details(brandId)).autoRenewal).toMatchObject({
        problem: 'PROVIDER',
        nextChargeAt: null,
      });
      const response = await call('put', at(brandId, '/auto-renewal/PLAN'), {
        ...VERSION,
        expectedAmount: prices.master,
      });
      expect(response.status).toBe(409);
      expect(JSON.stringify(response.body)).toContain('RENEWAL_NOT_AVAILABLE');
    });

    it('silent for a day: the owner may pay, the admin is told, late money is not lost', async () => {
      const brandId = await renewing();
      const chargeAt = await announced(brandId);
      provider.loseNextAnswer();
      await job.run(plus(chargeAt, MINUTE));
      provider.goSilent();
      await checks.reconcile(plus(chargeAt, 26 * HOUR));
      const [charge] = await charges(brandId);
      expect(charge).toMatchObject({ status: 'EXPIRED' });
      const lost = async () =>
        (await app.get(BillingDirectoryService).troubledPayments()).filter(
          ({ payment, lostCharge }) => payment.id === charge.id && lostCharge,
        );
      expect(await lost()).toHaveLength(1);
      provider.hearAgain();
      expect((await ask(brandId)).status).toBe(201);
      await checks.reconcile(plus(chargeAt, 40 * HOUR));
      const money = await db.providerTransaction.findMany({
        where: { paymentId: charge.id },
      });
      expect(money).toHaveLength(1);
      expect(await lost()).toHaveLength(0);
    });

    it('a request to the manager holds it; without the request the owners are told anew', async () => {
      const brandId = await renewing();
      const chargeAt = await announced(brandId);
      const { body } = await ask(brandId, {
        way: 'MANUAL',
        renewal: undefined,
      });
      await job.run(plus(chargeAt, MINUTE));
      expect(await charges(brandId)).toEqual([]);
      await call(
        'post',
        at(brandId, `/payments/${body.responseValue.payment.id}/cancel`),
      ).expect(201);
      expect(await notices(brandId)).toEqual([
        'RENEWAL_UPCOMING',
        'RENEWAL_INVOICED',
      ]);
      await job.run(plus(chargeAt, 20 * MINUTE));
      expect(await charges(brandId)).toEqual([]);
      expect((await notices(brandId)).at(-1)).toBe('RENEWAL_UPCOMING');
      await job.run(plus(chargeAt, 25 * HOUR));
      expect(await charges(brandId)).toMatchObject([{ status: 'PAID' }]);
    });

    it('never after the access is closed', async () => {
      const brandId = await renewing();
      const chargeAt = await announced(brandId);
      await db.subscription.update({
        where: { brandId },
        data: { suspendedAt: new Date() },
      });
      await job.run(plus(chargeAt, MINUTE));
      expect(await charges(brandId)).toEqual([]);
      expect((await consents(brandId))[0].problem).toBe('CLOSED');
    });
  });

  describe('it stops', () => {
    const stopped = (brandId: string) =>
      events(brandId, 'billing.auto-renewal-stopped');

    /** No card, nothing to charge. */
    async function expectOff(brandId: string, reason: string) {
      expect((await cards(brandId)).filter((card) => !card.revokedAt)).toEqual(
        [],
      );
      expect(
        (await consents(brandId)).filter((consent) => !consent.disabledAt),
      ).toEqual([]);
      expect((await consents(brandId)).at(-1)).toMatchObject({
        disableReason: reason,
      });
      await job.run(plus(await paidUntil(brandId), -HOUR));
      expect(await charges(brandId)).toEqual([]);
    }

    it('by the owner, who does not need a letter about it', async () => {
      const brandId = await renewing();
      const { body } = await call(
        'delete',
        at(brandId, '/auto-renewal/PLAN'),
      ).expect(200);
      expect(body.responseValue).toMatchObject({
        autoRenewal: null,
        card: null,
      });
      await expectOff(brandId, 'OWNER');
      expect(await stopped(brandId)).toEqual([]);
    });

    it('with the card', async () => {
      const brandId = await renewing();
      await call('delete', at(brandId, '/card')).expect(200);
      await expectOff(brandId, 'OWNER');
    });

    it('by an administrator with a reason', async () => {
      const brandId = await renewing();
      const path = `/admin/billing/subscriptions/${brandId}/auto-renewal/PLAN/disable`;
      const before = await call(
        'get',
        `/admin/billing/subscriptions/${brandId}`,
        {},
        admin,
      ).expect(200);
      expect(before.body.responseValue).toMatchObject({
        renewals: [{ purpose: 'PLAN', enabled: true }],
        card: { last4: '4242' },
      });
      expect((await call('post', path, { reason: 'x' }, owner)).status).toBe(
        403,
      );
      // Without a reason: that is for the owners.
      await call('delete', at(brandId, '/card'), {}, admin).expect(403);
      await call('delete', at(brandId, '/auto-renewal/PLAN'), {}, admin).expect(
        403,
      );
      await call('post', path, { reason: 'Попросил по телефону' }, admin);
      await expectOff(brandId, 'ADMIN');
      // The words of an administrator are not for the owner.
      const history = await call('get', at(brandId, '/events')).expect(200);
      expect(JSON.stringify(history.body)).toContain('RENEWAL_DISABLED');
      expect(JSON.stringify(history.body)).not.toContain('по телефону');
      expect(await stopped(brandId)).toMatchObject([
        { reason: 'ADMIN', purposes: ['PLAN'], cardUserId: ownerId },
      ]);
    });

    it('when whoever gave the card is not an owner any more', async () => {
      const brandId = await renewing();
      await db.brandMembership.create({
        data: {
          userId: await person(),
          brandId,
          role: BusinessRole.OWNER,
        },
      });
      await db.brandMembership.deleteMany({
        where: { brandId, userId: ownerId },
      });
      await job.run(new Date());
      await expectOff(brandId, 'OWNER_CHANGED');
      expect(await stopped(brandId)).toMatchObject([
        { reason: 'OWNER_CHANGED', cardUserId: ownerId },
      ]);
    });

    it('when the business is deleted', async () => {
      const brandId = await renewing();
      await call('delete', `/brands/${brandId}`).expect(204);
      await expectOff(brandId, 'BRAND_DELETED');
    });

    it.each([true, false])(
      'when the payment is disputed, its money still waits for a decision: %s',
      async (isHeld) => {
        const brandId = await business();
        const response = await ask(brandId);
        const id = await payAsked(response);
        await call('post', at(brandId, `/payments/${id}/check`)).expect(200);
        if (isHeld)
          await db.providerTransaction.updateMany({
            where: { paymentId: id },
            data: { decision: 'NOT_APPLIED', reason: 'RULE' },
          });
        const { ref } = response.body.responseValue.nextAction.fields;
        const { body, headers } = provider.dispute({
          ref,
          expiresAt: inMs(HOUR),
        });
        await http()
          .post('/public/billing/webhooks/fake')
          .set({ ...headers, 'content-type': 'application/json' })
          .send(body.toString())
          .expect(200);
        await expectOff(brandId, 'DISPUTE');
      },
    );

    it('when a refund begins', async () => {
      const brandId = await business();
      const id = await pay(brandId);
      const question = {
        reason: 'REMAINDER',
        requestedOn: new Date().toLocaleDateString('sv-SE', {
          timeZone: 'Europe/Minsk',
        }),
      };
      const refunds = `/admin/billing/payments/${id}/refunds`;
      const { body } = await call(
        'post',
        `${refunds}/preview`,
        question,
        admin,
      ).expect(200);
      const { amount, outcomes } = body.responseValue;
      await call(
        'post',
        refunds,
        {
          ...question,
          idempotencyKey: randomUUID(),
          access: outcomes[0].access,
          amount,
          shownAmount: amount,
          shownEndsAfter: outcomes[0].endsAfter ?? undefined,
        },
        admin,
      ).expect(200);
      await expectOff(brandId, 'REFUND');
    });

    it('when the owner pays once for something else, not when for the same', async () => {
      const brandId = await renewing();
      await pay(brandId, { renewal: undefined });
      expect((await details(brandId)).autoRenewal).toMatchObject({
        enabled: true,
      });
      await pay(brandId, {
        planCode: 'team',
        expectedAmount: prices.team,
        renewal: undefined,
      });
      await expectOff(brandId, 'OTHER_PURCHASE');
    });
  });

  describe('the price', () => {
    /** As if the last price list had been another one when the owner agreed. */
    const agreedFor = (brandId: string, amount: string) =>
      db.renewalConsent.updateMany({
        where: { subscription: { brandId } },
        data: { amount },
      });

    it('has grown: the owners are told, the next charge is for the old one', async () => {
      const brandId = await renewing();
      const old = (Number(prices.master) - 1).toFixed(2);
      await agreedFor(brandId, old);
      const chargeAt = new Date(
        (await details(brandId)).autoRenewal!.nextChargeAt!,
      );
      await job.run(plus(chargeAt, -3 * DAY + MINUTE));
      expect((await notices(brandId)).sort()).toEqual([
        'RENEWAL_PRICE_CHANGED',
        'RENEWAL_UPCOMING',
      ]);
      await job.run(plus(chargeAt, MINUTE));
      const [first] = await charges(brandId);
      expect(first.amount.toFixed(2)).toBe(old);
      const next = plus(await paidUntil(brandId), -14 * HOUR);
      await job.run(plus(next, -3 * DAY + MINUTE));
      await job.run(plus(next, MINUTE));
      const second = (await charges(brandId))[1];
      expect(second.amount.toFixed(2)).toBe(prices.master);
    });

    it('has fallen: the smaller one is charged', async () => {
      const brandId = await renewing();
      await agreedFor(brandId, (Number(prices.master) + 5).toFixed(2));
      const chargeAt = await announced(brandId);
      await job.run(plus(chargeAt, MINUTE));
      const [charge] = await charges(brandId);
      expect(charge.amount.toFixed(2)).toBe(prices.master);
    });
  });

  it('another plan by the owner: with the new sum it goes on, without it waits', async () => {
    const brandId = await renewing();
    const quote = await call(
      'get',
      at(brandId, '/plan-change-quote?planCode=team'),
    );
    const { renewal } = quote.body.responseValue;
    expect(renewal).toMatchObject({ amount: prices.team });
    await call('post', at(brandId, '/plan-change'), {
      planCode: 'team',
      renewal: { ...VERSION, expectedAmount: renewal.amount },
    }).expect(201);
    expect((await details(brandId)).autoRenewal).toMatchObject({
      enabled: true,
      amount: prices.team,
      problem: null,
    });
    await call('post', at(brandId, '/plan-change'), {
      planCode: 'master',
    }).expect(201);
    expect((await details(brandId)).autoRenewal).toMatchObject({
      enabled: true,
      nextChargeAt: null,
      problem: 'TERMS_CHANGED',
    });
    await call('put', at(brandId, '/auto-renewal/PLAN'), {
      ...VERSION,
      expectedAmount: prices.master,
    }).expect(200);
    expect((await details(brandId)).autoRenewal).toMatchObject({
      amount: prices.master,
      problem: null,
    });
  });

  it('the AI renews itself after the plan, on the same card', async () => {
    const brandId = await renewing();
    const base = `/brands/${brandId}/client-bot/ai`;
    await buyAi(brandId, 150);
    const state = await call('get', base).expect(200);
    const { autoRenewal, card } = state.body.responseValue;
    expect(autoRenewal).toMatchObject({ enabled: true, problem: null });
    expect(card).toMatchObject({ last4: '4242' });

    const chargeAt = new Date(autoRenewal.nextChargeAt);
    await job.run(plus(chargeAt, -3 * DAY + MINUTE));
    await job.run(plus(chargeAt, MINUTE));
    const made = await charges(brandId);
    expect(made.map(({ purpose }) => purpose)).toContain('AI_CLIENT_BOOKING');
    expect(
      made.filter(({ purpose }) => purpose === 'AI_CLIENT_BOOKING'),
    ).toMatchObject([
      { status: 'PAID', addonDialogs: 150, billingPeriod: 'MONTH' },
    ]);

    // A bigger pack for the days left: with the new sum the auto-renewal goes on with it, by the month as before.
    const upgrade = await buyAi(brandId, 500);
    expect(upgrade).toMatchObject({ kind: 'UPGRADE' });
    expect(
      (await call('get', base).expect(200)).body.responseValue.autoRenewal,
    ).toMatchObject({
      enabled: true,
      problem: null,
      amount: upgrade.renewal.amount,
    });

    // Switched off for the AI, the plan goes on and the card stays.
    await call('delete', at(brandId, '/auto-renewal/AI_CLIENT_BOOKING')).expect(
      200,
    );
    expect(await details(brandId)).toMatchObject({
      autoRenewal: { enabled: true },
      card: { last4: '4242' },
    });
  });
});
