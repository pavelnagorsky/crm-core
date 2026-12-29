import { randomBytes, randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  BusinessRole,
  NotAppliedReason,
  Prisma,
  SubscriptionPayment,
  UserRole,
} from '@prisma/client';
import request from 'supertest';
import { DatabaseService } from '../src/database/database.service.js';
import { AuthService } from '../src/modules/auth/services/auth.service.js';
import { BillingDirectoryService } from '../src/modules/billing/directory/services/billing-directory.service.js';
import { PaymentReconcileCron } from '../src/modules/billing/jobs/services/payment-reconcile.cron.js';
import { OnlineMoneyMailService } from '../src/modules/billing/mail/services/online-money-mail.service.js';
import { ONLINE_PROVIDERS } from '../src/modules/billing/payments/online/constants/online-providers.token.js';
import { OnlineOutcome } from '../src/modules/billing/payments/online/enums/online-outcome.enum.js';
import { OpenedPage } from '../src/modules/billing/payments/online/interfaces/opened-page.interface.js';
import { ReceiptClient } from '../src/modules/billing/documents/clients/receipt.client.js';
import { PaymentDocumentService } from '../src/modules/billing/documents/services/payment-document.service.js';
import { ProviderRequest } from '../src/modules/billing/payments/online/interfaces/provider-request.interface.js';
import { PreAuthorizationService } from '../src/modules/billing/payments/online/services/pre-authorization.service.js';
import { ProviderOperationService } from '../src/modules/billing/payments/online/services/provider-operation.service.js';
import { SettlementService } from '../src/modules/billing/payments/online/services/settlement.service.js';
import { SubscriptionPaymentService } from '../src/modules/billing/payments/services/subscription-payment.service.js';
import { FakeOnlineProvider } from '../src/modules/billing/payments/online/testing/fake-online-provider.js';
import {
  BEPAID_TEST_SETTINGS,
  BepaidStand,
} from '../src/modules/billing/payments/providers/bepaid/testing/bepaid-stand.js';
import { PrivateObjectsService } from '../src/modules/files/services/private-objects.service.js';
import { NotificationsService } from '../src/modules/notifications/services/notifications.service.js';
import { GlobalExceptionFilter } from '../src/shared/filters/exception.filter.js';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';
import { exceptionFactory } from '../src/shared/validation/exception-factory.js';

/**
 * Online payments from the button of the owner to the paid period, over HTTP on a real database with a provider in
 * memory. Everything written belongs to throwaway businesses; no letter leaves: the notifications are a stub.
 */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const inMs = (ms: number) => new Date(Date.now() + ms);

interface Started {
  payment: { id: string; status: string };
  nextAction: { type: string; fields?: { ref: string } };
}

interface Opened {
  brandId: string;
  id: string;
  page: { ref: string; expiresAt: Date };
}

describe('online payments', () => {
  const mark = `pay${randomUUID().slice(0, 8)}`;
  const provider = new FakeOnlineProvider();
  const bepaid = new BepaidStand();
  const brands: string[] = [];
  const users: string[] = [];
  let app: INestApplication;
  let db: DatabaseService;
  let owner: string;
  let ownerId: string;
  let admin: string;
  let cron: PaymentReconcileCron;
  let prices: Record<string, string>;

  const http = () => request(app.getHttpServer());

  /** Nothing is written into the real storage. */
  const files = {
    save: vi.fn(async () => `${mark}/${randomUUID()}.pdf`),
    sign: vi.fn(async (key: string, name: string) => ({
      url: `https://files.example.test/${key}?name=${name}`,
      expiresAt: inMs(HOUR),
    })),
    delete: vi.fn(async (keys: string[]) => keys),
  };
  const receipts = { read: vi.fn() };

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

  const ask = (brandId: string, plan = 'master', way = 'ONLINE') =>
    http()
      .post(`/brands/${brandId}/subscription/payments`)
      .set('Authorization', `Bearer ${owner}`)
      .send({
        planCode: plan,
        billingPeriod: 'MONTH',
        expectedAmount: prices[plan],
        way,
      });

  const act = (brandId: string, id: string, what: 'check' | 'cancel') =>
    http()
      .post(`/brands/${brandId}/subscription/payments/${id}/${what}`)
      .set('Authorization', `Bearer ${owner}`);

  async function open(brandId: string, plan = 'master'): Promise<Opened> {
    const response = await ask(brandId, plan).expect(201);
    const { payment, nextAction } = response.body.responseValue as Started;
    expect(nextAction.type).toBe('FORM_POST');
    const { expiresAt } = await operationOf(payment.id);
    return {
      brandId,
      id: payment.id,
      page: { ref: nextAction.fields!.ref, expiresAt },
    };
  }

  const openNew = async (plan?: string) => open(await business(), plan);

  const askAi = async (brandId: string, dialogs = 150) => {
    const quote = await http()
      .post(`/brands/${brandId}/client-bot/ai/quote`)
      .set('Authorization', `Bearer ${owner}`)
      .send({ dialogs, billingPeriod: 'MONTH' })
      .expect(200);
    const { body } = await http()
      .post(`/brands/${brandId}/client-bot/ai/payments`)
      .set('Authorization', `Bearer ${owner}`)
      .send({
        dialogs,
        billingPeriod: 'MONTH',
        expectedAmount: quote.body.responseValue.amount,
        way: 'ONLINE',
      })
      .expect(201);
    const { payment, nextAction } = body.responseValue as Started;
    const { expiresAt } = await operationOf(payment.id);
    return {
      brandId,
      id: payment.id,
      page: { ref: nextAction.fields!.ref, expiresAt },
    };
  };

  const notify = ({ body, headers }: ProviderRequest, code = 'fake') =>
    http()
      .post(`/public/billing/webhooks/${code}`)
      .set('Content-Type', 'application/json')
      .set(headers as Record<string, string>)
      .send(body.toString());

  const paymentOf = (id: string): Promise<SubscriptionPayment> =>
    db.subscriptionPayment.findUniqueOrThrow({ where: { id } });
  const operationOf = (paymentId: string) =>
    db.providerOperation.findFirstOrThrow({ where: { paymentId } });
  const moneyOf = (paymentId: string) =>
    db.providerTransaction.findMany({
      where: { paymentId },
      orderBy: { createdAt: 'asc' },
    });
  const subscriptionOf = (brandId: string) =>
    db.subscription.findUniqueOrThrow({
      where: { brandId },
      include: { plan: true },
    });
  const events = async (brandId: string, name: string) =>
    (await db.domainEvent.findMany({ where: { brandId } })).filter(
      (event) => event.type === name,
    );

  /** The money bought a month once: one row of money, one event, the plan is on. */
  async function expectPaid({ id, brandId }: Opened, plan = 'master') {
    expect(await paymentOf(id)).toMatchObject({
      status: 'PAID',
      method: 'CARD',
      failureReason: null,
    });
    expect(await moneyOf(id)).toMatchObject([{ decision: 'APPLIED' }]);
    expect(await operationOf(id)).toMatchObject({
      state: 'SUCCEEDED',
      nextCheckAt: null,
    });
    const subscription = await subscriptionOf(brandId);
    expect(subscription.plan?.code).toBe(plan);
    expect(subscription.paidUntil!.getTime()).toBeGreaterThan(
      inMs(35 * DAY).getTime(),
    );
    expect(subscription.paidUntil!.getTime()).toBeLessThan(
      inMs(45 * DAY).getTime(),
    );
    expect(await events(brandId, 'billing.payment-received')).toHaveLength(1);
  }

  /** The money is kept and waits for a person; the business got nothing for it. */
  async function expectHeld({ id, brandId }: Opened, reason: NotAppliedReason) {
    const [money] = (await moneyOf(id)).slice(-1);
    expect(money).toMatchObject({ decision: 'NOT_APPLIED', reason });
    const told = await events(brandId, 'billing.payment-not-applied');
    expect(told).toHaveLength(1);
    expect(told[0].data).toMatchObject({ transactionId: money.id, reason });
    return money;
  }

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    process.env.API_PUBLIC_URL = 'https://api.example.test';
    process.env.SAVED_CARDS_KEY = randomBytes(32).toString('hex');
    const { AppModule } = await import('../src/app.module.js');
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ONLINE_PROVIDERS)
      .useValue([provider, bepaid.provider])
      .overrideProvider(NotificationsService)
      .useValue({ enqueue: vi.fn(), sendSecret: vi.fn(), sendEmail: vi.fn() })
      .overrideProvider(PrivateObjectsService)
      .useValue(files)
      .overrideProvider(ReceiptClient)
      .useValue(receipts)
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
    cron = new PaymentReconcileCron(
      app.get(ProviderOperationService),
      app.get(SettlementService),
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

  afterEach(() => {
    provider.hearAgain();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    const brandId = { in: brands };
    if (db) {
      const payment = { brandId };
      // The job has made them for other businesses of this database too.
      await db.paymentDocument.deleteMany({
        where: { storageKey: { startsWith: `${mark}/` } },
      });
      await db.paymentRefund.deleteMany({ where: { payment } });
      await db.subscriptionPeriod.deleteMany({ where: { payment } });
      await db.providerTransaction.deleteMany({ where: { payment } });
      await db.providerOperation.deleteMany({ where: { payment } });
      await db.aiAddonPeriod.deleteMany({ where: { brandId } });
      await db.subscriptionPayment.deleteMany({ where: { brandId } });
      await db.paymentLink.deleteMany({ where: { brandId } });
      await db.domainEvent.deleteMany({ where: { brandId } });
      await db.brand.deleteMany({ where: { id: brandId } });
      await db.user.deleteMany({ where: { id: { in: users } } });
    }
    await app?.close();
  }, 120_000);

  describe('the page', () => {
    it('is the same one when the same thing is asked for again', async () => {
      const first = await openNew();
      const again = await open(first.brandId);
      expect(again).toMatchObject({ id: first.id, page: first.page });
    });

    it('is opened once by a double click', async () => {
      const brandId = await business();
      const answers = await Promise.all([ask(brandId), ask(brandId)]);
      const statuses = answers.map(({ status }) => status).sort();
      expect([
        [201, 201],
        [201, 409],
      ]).toContainEqual(statuses);
      const payments = await db.subscriptionPayment.findMany({
        where: { brandId },
      });
      expect(payments).toMatchObject([{ status: 'PENDING' }]);
    });

    it('gives way to a payment for another plan', async () => {
      const first = await openNew();
      const second = await open(first.brandId, 'team');
      expect(second.id).not.toBe(first.id);
      expect(await paymentOf(first.id)).toMatchObject({ status: 'CANCELED' });
    });

    it('did not open: the payment is closed and may be asked for again', async () => {
      const brandId = await business();
      provider.goSilent();
      const { body } = await ask(brandId).expect(502);
      expect(JSON.stringify(body)).toContain('PAYMENT_PAGE_FAILED');
      const [payment] = await db.subscriptionPayment.findMany({
        where: { brandId },
      });
      expect(payment).toMatchObject({
        status: 'CANCELED',
        failureReason: 'page_failed',
      });
      expect(await operationOf(payment.id)).toMatchObject({
        state: 'NOT_STARTED',
        nextCheckAt: null,
      });
      provider.hearAgain();
      await open(brandId);
    });

    it('is refused when the price is not the one on the screen', async () => {
      const brandId = await business();
      const response = await http()
        .post(`/brands/${brandId}/subscription/payments`)
        .set('Authorization', `Bearer ${owner}`)
        .send({
          planCode: 'master',
          billingPeriod: 'MONTH',
          expectedAmount: '1.00',
          way: 'ONLINE',
        })
        .expect(409);
      expect(JSON.stringify(response.body)).toContain('PAYMENT_QUOTE_CHANGED');
    });
  });

  describe('paid', () => {
    it('by the notification, and a repeat changes nothing', async () => {
      const opened = await openNew();
      provider.pay(opened.page, 'good');
      await notify(provider.webhook(opened.page)).expect(200);
      await expectPaid(opened);
      await notify(provider.webhook(opened.page)).expect(200);
      await act(opened.brandId, opened.id, 'check').expect(200);
      await expectPaid(opened);
    });

    it('by the return of the payer', async () => {
      const opened = await openNew('team');
      provider.pay(opened.page, 'good');
      const { body } = await act(opened.brandId, opened.id, 'check');
      expect(body.responseValue).toMatchObject({
        payment: { status: 'PAID' },
        nextAction: { type: 'NONE' },
      });
      await expectPaid(opened, 'team');
    });

    it('by the job when nobody told us', async () => {
      const opened = await openNew();
      provider.pay(opened.page, 'good');
      await cron.reconcile(new Date());
      expect(await paymentOf(opened.id)).toMatchObject({ status: 'PENDING' });
      await cron.reconcile(inMs(3 * MINUTE));
      await expectPaid(opened);
    });

    it('once when everybody comes at the same moment', async () => {
      const opened = await openNew();
      provider.pay(opened.page, 'good');
      const answers = await Promise.all([
        notify(provider.webhook(opened.page)),
        notify(provider.webhook(opened.page)),
        act(opened.brandId, opened.id, 'check'),
        act(opened.brandId, opened.id, 'check'),
        cron.reconcile(inMs(3 * MINUTE)),
      ]);
      for (const answer of answers.slice(0, 4))
        expect((answer as { status: number }).status).toBe(200);
      await expectPaid(opened);
    });

    it('and the owner who presses «Отменить» hears that it is paid', async () => {
      const opened = await openNew();
      provider.pay(opened.page, 'good');
      const { body } = await act(opened.brandId, opened.id, 'cancel').expect(
        409,
      );
      expect(JSON.stringify(body)).toContain('PAYMENT_JUST_PAID');
      await expectPaid(opened);
    });

    it('late, after the page has expired: nothing has changed since, so it is accepted', async () => {
      const opened = await openNew();
      provider.expire(opened.page);
      await act(opened.brandId, opened.id, 'check').expect(200);
      expect(await paymentOf(opened.id)).toMatchObject({ status: 'EXPIRED' });
      provider.pay(opened.page, 'good');
      await cron.reconcile(inMs(4 * HOUR));
      await expectPaid(opened);
    });
  });

  describe('not paid', () => {
    it('refused by the bank', async () => {
      const opened = await openNew();
      provider.pay(opened.page, 'empty');
      await notify(provider.webhook(opened.page)).expect(200);
      expect(await paymentOf(opened.id)).toMatchObject({
        status: 'FAILED',
        failureReason: 'INSUFFICIENT_FUNDS',
      });
      expect(await moneyOf(opened.id)).toEqual([]);
      expect((await subscriptionOf(opened.brandId)).paidUntil).toBeNull();
      // Another try is another payment.
      expect((await open(opened.brandId)).id).not.toBe(opened.id);
    });

    it('canceled by the owner', async () => {
      const opened = await openNew();
      await act(opened.brandId, opened.id, 'cancel').expect(201);
      expect(await paymentOf(opened.id)).toMatchObject({
        status: 'CANCELED',
        failureReason: 'canceled_by_owner',
      });
    });

    it('while the bank is thinking nothing is closed, but not for longer than a quarter of an hour', async () => {
      const opened = await openNew();
      provider.pay(opened.page, 'good', { outcome: OnlineOutcome.PENDING });
      await act(opened.brandId, opened.id, 'cancel').expect(409);
      const { id, authorizedAt } = await operationOf(opened.id);
      expect(authorizedAt).not.toBeNull();
      await db.providerOperation.update({
        where: { id },
        data: { authorizedAt: inMs(-16 * MINUTE) },
      });
      await act(opened.brandId, opened.id, 'cancel').expect(201);
      expect(await paymentOf(opened.id)).toMatchObject({ status: 'CANCELED' });
      // It has thought it over after all, and nothing has changed since.
      provider.settle();
      await notify(provider.webhook(opened.page)).expect(200);
      await expectPaid(opened);
    });

    it('the provider is silent: nothing is closed by the owner, the job frees the payment in a day and goes on asking', async () => {
      const opened = await openNew();
      provider.goSilent();
      await act(opened.brandId, opened.id, 'cancel').expect(409);
      await notify(provider.webhook(opened.page)).expect(503);
      expect(await paymentOf(opened.id)).toMatchObject({ status: 'PENDING' });
      await cron.reconcile(inMs(28 * HOUR));
      expect(await paymentOf(opened.id)).toMatchObject({ status: 'EXPIRED' });
      expect(await operationOf(opened.id)).toMatchObject({
        state: 'OPEN',
        nextCheckAt: expect.any(Date),
      });
      provider.hearAgain();
      provider.pay(opened.page, 'good');
      await cron.reconcile(inMs(30 * HOUR));
      await expectPaid(opened);
    });
  });

  describe('money that buys nothing is kept', () => {
    it('for a plan that was left behind', async () => {
      const left = await openNew();
      const paid = await open(left.brandId, 'team');
      provider.pay(paid.page, 'good');
      await notify(provider.webhook(paid.page)).expect(200);
      provider.pay(left.page, 'good');
      await notify(provider.webhook(left.page)).expect(200);
      await expectHeld(left, NotAppliedReason.SUPERSEDED);
      await expectPaid(paid, 'team');
    });

    it('for a price of «Сеть» that has been agreed anew', async () => {
      const agree = (price: string) =>
        http()
          .put(`/admin/billing/subscriptions/${brandId}/plan`)
          .set('Authorization', `Bearer ${admin}`)
          .send({
            planCode: 'network',
            billingPeriod: 'MONTH',
            customStaffLimit: 60,
            customCurrency: 'BYN',
            customMonthlyPrice: price,
            convertRemaining: true,
            reason: 'Договорились',
          })
          .expect(200);
      const brandId = await business();
      await agree('500.00');
      prices.network = '500.00';
      const old = await open(brandId, 'network');
      await agree('450.00');
      expect(await paymentOf(old.id)).toMatchObject({ status: 'CANCELED' });
      provider.pay(old.page, 'good');
      await notify(provider.webhook(old.page)).expect(200);
      await expectHeld(old, NotAppliedReason.TERMS_CHANGED);
      expect((await subscriptionOf(brandId)).paidUntil).toBeNull();

      prices.network = '450.00';
      const agreed = await open(brandId, 'network');
      provider.pay(agreed.page, 'good');
      await notify(provider.webhook(agreed.page)).expect(200);
      await expectPaid(agreed, 'network');
    });

    it('for prices of another country', async () => {
      const opened = await openNew();
      await http()
        .put(`/admin/billing/subscriptions/${opened.brandId}/country`)
        .set('Authorization', `Bearer ${admin}`)
        .send({ countryCode: 'PL', reason: 'Переехали' })
        .expect(200);
      expect(await paymentOf(opened.id)).toMatchObject({
        status: 'CANCELED',
        failureReason: 'country_changed',
      });
      provider.pay(opened.page, 'good');
      await notify(provider.webhook(opened.page)).expect(200);
      await expectHeld(opened, NotAppliedReason.TERMS_CHANGED);
    });

    it('the second time on the same page', async () => {
      const opened = await openNew();
      provider.pay(opened.page, 'good');
      await notify(provider.webhook(opened.page)).expect(200);
      const { paidUntil } = await subscriptionOf(opened.brandId);
      provider.pay(opened.page, 'good');
      await notify(provider.webhook(opened.page)).expect(200);
      await expectHeld(opened, NotAppliedReason.SECOND_PAYMENT);
      expect(await paymentOf(opened.id)).toMatchObject({ status: 'PAID' });
      expect((await subscriptionOf(opened.brandId)).paidUntil).toEqual(
        paidUntil,
      );
    });

    it.each([
      ['another amount', { amount: new Prisma.Decimal('1.00') }, 'MISMATCH'],
      ['another currency', { currency: 'RUB' }, 'MISMATCH'],
      ['real money for a test shop', { isTest: false }, 'TEST_MODE'],
    ] as const)('%s', async (_, differs, reason) => {
      const opened = await openNew();
      provider.pay(opened.page, 'good', differs);
      await notify(provider.webhook(opened.page)).expect(200);
      const money = await expectHeld(opened, reason);
      if ('amount' in differs) expect(money.amount.toFixed(2)).toBe('1.00');
      expect(await paymentOf(opened.id)).toMatchObject({
        status: 'CANCELED',
        failureReason: 'money_not_applied',
      });
      expect((await subscriptionOf(opened.brandId)).paidUntil).toBeNull();
    });

    it('for a business that has been deleted', async () => {
      const opened = await openNew();
      await db.brand.update({
        where: { id: opened.brandId },
        data: { deletedAt: new Date() },
      });
      provider.pay(opened.page, 'good');
      await notify(provider.webhook(opened.page)).expect(200);
      const money = await expectHeld(opened, NotAppliedReason.BRAND_DELETED);
      const mails = app.get(OnlineMoneyMailService);
      await expect(
        mails.notApplied(await paymentOf(opened.id), money),
      ).resolves.toBeInstanceOf(Array);
    });

    it('and the owner is told that we are on it', async () => {
      const opened = await openNew();
      provider.pay(opened.page, 'good', { currency: 'RUB' });
      await notify(provider.webhook(opened.page)).expect(200);
      const [money] = await moneyOf(opened.id);
      const told = async (isTest: boolean) =>
        JSON.stringify(
          await app
            .get(OnlineMoneyMailService)
            .notApplied(await paymentOf(opened.id), { ...money, isTest }),
        );
      const real = await told(false);
      expect(real).toContain(`${mark}-0@example.com`);
      expect(real).toContain('subscription-money-held');
      // Nobody waits for test money.
      const test = await told(true);
      expect(test).not.toContain(`${mark}-0@example.com`);
      expect(test).toContain('TEST_MONEY');
    });
  });

  it('money for a suspended business is applied, the admin is told, the business stays closed', async () => {
    const opened = await openNew();
    await db.subscription.update({
      where: { brandId: opened.brandId },
      data: { suspendedAt: new Date() },
    });
    provider.pay(opened.page, 'good');
    await notify(provider.webhook(opened.page)).expect(200);
    await expectPaid(opened);
    expect((await subscriptionOf(opened.brandId)).suspendedAt).not.toBeNull();
    const emails = await app
      .get(OnlineMoneyMailService)
      .acceptedWhileSuspended(await paymentOf(opened.id));
    expect(JSON.stringify(emails)).toContain('SUSPENDED');
  });

  it('money for a page whose address was never saved is still money', async () => {
    const opened = await openNew();
    const { id } = await operationOf(opened.id);
    await db.providerOperation.update({
      where: { id },
      data: {
        state: 'NOT_STARTED',
        externalRef: null,
        pageAction: Prisma.DbNull,
      },
    });
    await db.subscriptionPayment.update({
      where: { id: opened.id },
      data: { status: 'CANCELED', failureReason: 'page_failed' },
    });
    provider.pay(opened.page, 'good');
    await notify(provider.webhookWithTransaction(opened.page)).expect(200);
    await expectPaid(opened);
  });

  describe('beside a request to the manager', () => {
    const PAST = inMs(-DAY);
    const confirm = (id: string) =>
      http()
        .post(`/admin/billing/payments/${id}/confirm`)
        .set('Authorization', `Bearer ${admin}`)
        .send({ paidAt: new Date().toISOString(), method: 'BANK_TRANSFER' });
    /** An invoice nobody paid in time, then a page opened. */
    const expiredThenOpened = async () => {
      const brandId = await business();
      const { body } = await ask(brandId, 'master', 'MANUAL').expect(201);
      const { id } = (body.responseValue as Started).payment;
      await db.subscriptionPayment.update({
        where: { id },
        data: { status: 'EXPIRED', createdAt: PAST, expiresAt: PAST },
      });
      return { request: id, opened: await open(brandId) };
    };
    const unsettled = async () =>
      (await app.get(SubscriptionPaymentService).findUnsettled()).map(
        ({ id }) => id,
      );

    it('a page nobody paid on does not hide it from the manager, money does', async () => {
      const { request: id, opened } = await expiredThenOpened();
      expect(await unsettled()).toContain(id);
      await act(opened.brandId, opened.id, 'cancel').expect(201);
      expect(await unsettled()).toContain(id);
      const paid = await open(opened.brandId);
      provider.pay(paid.page, 'good');
      await notify(provider.webhook(paid.page)).expect(200);
      expect(await unsettled()).not.toContain(id);
    });

    it('«Оплачено» waits while the money of the page is moving, then closes the page', async () => {
      const { request: id, opened } = await expiredThenOpened();
      const { id: operationId } = await operationOf(opened.id);
      await db.providerOperation.update({
        where: { id: operationId },
        data: { authorizedAt: new Date(), authorizedUid: randomUUID() },
      });
      const { body } = await confirm(id).expect(409);
      expect(JSON.stringify(body)).toContain('PAYMENT_IN_PROGRESS');
      await db.providerOperation.update({
        where: { id: operationId },
        data: { authorizedAt: inMs(-16 * MINUTE) },
      });
      await confirm(id).expect(201);
      expect(await paymentOf(id)).toMatchObject({ status: 'PAID' });
      expect(await paymentOf(opened.id)).toMatchObject({
        status: 'CANCELED',
        failureReason: 'paid_otherwise',
      });
    });
  });

  describe('the AI', () => {
    it('is paid beside the plan: both pages stay open', async () => {
      const plan = await openNew();
      const ai = await askAi(plan.brandId);
      for (const { page } of [ai, plan]) {
        provider.pay(page, 'good');
        await notify(provider.webhook(page)).expect(200);
      }
      expect(await paymentOf(ai.id)).toMatchObject({ status: 'PAID' });
      expect(await paymentOf(plan.id)).toMatchObject({ status: 'PAID' });
      expect(
        await db.aiAddonPeriod.count({ where: { brandId: plan.brandId } }),
      ).toBe(1);
    });

    it('a bigger pack for months that have changed: kept, the months are as they were', async () => {
      const { brandId } = await openNew();
      const pack = await askAi(brandId);
      provider.pay(pack.page, 'good');
      await notify(provider.webhook(pack.page)).expect(200);
      const bigger = await askAi(brandId, 500);
      await db.aiAddonPeriod.updateMany({
        where: { brandId },
        data: { dialogs: 700 },
      });
      provider.pay(bigger.page, 'good');
      await notify(provider.webhook(bigger.page)).expect(200);
      expect((await moneyOf(bigger.id)).at(-1)).toMatchObject({
        decision: 'NOT_APPLIED',
        reason: NotAppliedReason.AI_OUTDATED,
      });
      expect(await paymentOf(bigger.id)).toMatchObject({
        status: 'CANCELED',
        periodStart: null,
      });
      expect(
        await db.aiAddonPeriod.findMany({
          where: { brandId },
          select: { dialogs: true },
        }),
      ).toEqual([{ dialogs: 700 }]);
    });

    it('was turned off meanwhile: the money is kept', async () => {
      const ai = await askAi(await business());
      const key = { brandId: ai.brandId, feature: 'CLIENT_BOOKING' } as const;
      await db.aiAddon.upsert({
        where: { brandId_feature: key },
        create: { ...key, disabledAt: new Date() },
        update: { disabledAt: new Date() },
      });
      provider.pay(ai.page, 'good');
      await notify(provider.webhook(ai.page)).expect(200);
      await expectHeld(ai, NotAppliedReason.AI_OFF);
    });
  });

  describe('a dispute', () => {
    it('is written down once and the access stays', async () => {
      const opened = await openNew();
      provider.pay(opened.page, 'good');
      await notify(provider.webhook(opened.page)).expect(200);
      const { accessEndsAt } = await subscriptionOf(opened.brandId);
      const dispute = provider.dispute(opened.page);
      await notify(dispute).expect(200);
      await notify(dispute).expect(200);
      expect(await moneyOf(opened.id)).toMatchObject([
        { kind: 'PAYMENT', decision: 'APPLIED' },
        { kind: 'CHARGEBACK', decision: 'RECORDED' },
      ]);
      expect(
        await events(opened.brandId, 'billing.payment-reversed'),
      ).toHaveLength(1);
      expect((await subscriptionOf(opened.brandId)).accessEndsAt).toEqual(
        accessEndsAt,
      );
    });
  });

  it('money sent back past us is written down, whichever news comes first', async () => {
    const opened = await openNew();
    provider.pay(opened.page, 'good');
    await notify(provider.refundOutside(opened.page)).expect(200);
    expect(await moneyOf(opened.id)).toMatchObject([
      { kind: 'PAYMENT', decision: 'APPLIED' },
      { kind: 'REFUND', decision: 'RECORDED' },
    ]);
    expect(
      await events(opened.brandId, 'billing.payment-reversed'),
    ).toHaveLength(1);
  });

  describe('refunds', () => {
    const asAdmin = (path: string, body: object = {}) =>
      http()
        .post(`/admin/billing/${path}`)
        .set('Authorization', `Bearer ${admin}`)
        .send(body);
    const today = () =>
      new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Minsk' });
    const paid = async (plan?: string) => {
      const opened = await openNew(plan);
      provider.pay(opened.page, 'good');
      await notify(provider.webhook(opened.page)).expect(200);
      return opened;
    };
    const preview = async (id: string, reason = 'REMAINDER') =>
      (
        await asAdmin(`payments/${id}/refunds/preview`, {
          reason,
          requestedOn: today(),
        }).expect(200)
      ).body.responseValue;

    /** What the dialog sends when nothing is changed by hand. */
    async function command(id: string, reason = 'REMAINDER') {
      const { amount, outcomes } = await preview(id, reason);
      const [{ access, endsAfter }] = outcomes;
      return {
        idempotencyKey: randomUUID(),
        reason,
        requestedOn: today(),
        access,
        amount,
        shownAmount: amount,
        shownEndsAfter: endsAfter ?? undefined,
      };
    }

    const refundsOf = (paymentId: string) =>
      db.paymentRefund.findMany({
        where: { paymentId },
        orderBy: { createdAt: 'asc' },
      });
    const receivedNow = async () => {
      const { body } = await http()
        .get('/admin/billing/payments/summary')
        .query({
          from: inMs(-HOUR).toISOString(),
          to: inMs(HOUR).toISOString(),
        })
        .set('Authorization', `Bearer ${admin}`)
        .expect(200);
      const [byn] = body.responseValue.currencies.filter(
        ({ currency }: { currency: string }) => currency === 'BYN',
      );
      return Number(byn?.received.total ?? 0);
    };

    /** The provider has finished what it was doing, the job asks. */
    async function finish(paymentId: string) {
      provider.settle();
      await db.providerOperation.updateMany({
        where: { paymentId, kind: 'REFUND', nextCheckAt: { not: null } },
        data: { nextCheckAt: inMs(-MINUTE) },
      });
      await cron.reconcile(new Date());
    }

    it('the remainder: asked for once, the access goes when the money has gone', async () => {
      const monthsPaid = async () =>
        (
          await app.get(BillingDirectoryService).monthlyPaymentCounts([brandId])
        ).get(brandId);
      const before = await receivedNow();
      const { id, brandId } = await paid();
      expect(await monthsPaid()).toBe(1);
      const { accessEndsAt, trialEndsAt } = await subscriptionOf(brandId);
      expect(await preview(id)).toMatchObject({
        paid: prices.master,
        amount: prices.master,
        rest: prices.master,
        lines: [],
        isByHand: false,
        outcomes: [
          {
            access: 'MONTH_END',
            endsBefore: accessEndsAt.toISOString(),
            endsAfter: trialEndsAt.toISOString(),
          },
        ],
      });
      const sent = await command(id);
      const { body } = await asAdmin(`payments/${id}/refunds`, sent).expect(
        200,
      );
      expect(body.responseValue).toMatchObject({
        refundedAmount: '0.00',
        refunds: [{ state: 'PENDING' }],
        actions: [],
      });
      expect((await subscriptionOf(brandId)).accessEndsAt).toEqual(
        accessEndsAt,
      );
      // The same button pressed again.
      await asAdmin(`payments/${id}/refunds`, sent).expect(200);
      await finish(id);
      await finish(id);
      expect(await refundsOf(id)).toMatchObject([{ state: 'SUCCEEDED' }]);
      expect(await monthsPaid()).toBeUndefined();
      expect(await moneyOf(id)).toMatchObject([
        { kind: 'PAYMENT' },
        { kind: 'REFUND', decision: 'RECORDED' },
      ]);
      expect(await subscriptionOf(brandId)).toMatchObject({
        paidUntil: null,
        accessEndsAt: trialEndsAt,
      });
      expect(await events(brandId, 'billing.payment-refunded')).toHaveLength(1);
      expect(await events(brandId, 'billing.payment-reversed')).toHaveLength(0);
      expect(await receivedNow()).toBeCloseTo(before, 2);
      const history = await http()
        .get(`/brands/${brandId}/subscription/payments`)
        .set('Authorization', `Bearer ${owner}`)
        .expect(200);
      expect(history.body.responseValue.items).toMatchObject([
        { id, refundedAmount: prices.master, isRefunding: false },
      ]);
      const [mail] = await app
        .get(OnlineMoneyMailService)
        .refunded(await paymentOf(id), (await refundsOf(id))[0], null);
      expect(JSON.stringify(mail)).toContain('subscription-payment-refunded');
    });

    it('is refused by the provider: the access stays, it may be tried again, a late success counts', async () => {
      const { id, brandId } = await paid();
      const { accessEndsAt } = await subscriptionOf(brandId);
      const troubles = async () =>
        (await app.get(BillingDirectoryService).troubledPayments())
          .filter(({ payment }) => payment.id === id)
          .map(({ declinedRefund }) => declinedRefund?.state);
      provider.refundOutcome = OnlineOutcome.DECLINED;
      await asAdmin(`payments/${id}/refunds`, await command(id)).expect(200);
      provider.refundOutcome = OnlineOutcome.PENDING;
      expect(await refundsOf(id)).toMatchObject([{ state: 'DECLINED' }]);
      expect((await subscriptionOf(brandId)).accessEndsAt).toEqual(
        accessEndsAt,
      );
      expect(await troubles()).toEqual(['DECLINED']);
      expect(await preview(id)).toMatchObject({ amount: prices.master });

      provider.settle({ refused: true });
      await finish(id);
      expect(await refundsOf(id)).toMatchObject([{ state: 'SUCCEEDED' }]);
      expect((await subscriptionOf(brandId)).paidUntil).toBeNull();
      expect(await troubles()).toEqual([]);
    });

    it('never began: after a day it is over and another one may start', async () => {
      const { id } = await paid();
      const moved = provider.moved('refund');
      provider.goSilent();
      await asAdmin(`payments/${id}/refunds`, await command(id)).expect(200);
      provider.hearAgain();
      await db.providerOperation.updateMany({
        where: { paymentId: id, kind: 'REFUND' },
        data: { createdAt: inMs(-26 * HOUR) },
      });
      await finish(id);
      expect(await refundsOf(id)).toMatchObject([{ state: 'DECLINED' }]);
      await asAdmin(`payments/${id}/refunds`, await command(id)).expect(200);
      await finish(id);
      expect((await refundsOf(id)).map(({ state }) => state)).toEqual([
        'DECLINED',
        'SUCCEEDED',
      ]);
      expect(provider.moved('refund')).toBe(moved + 1);
    });

    it('closing the payment leaves its refund alone', async () => {
      const { id } = await paid();
      provider.goSilent();
      await asAdmin(`payments/${id}/refunds`, await command(id)).expect(200);
      provider.hearAgain();
      await db.$transaction((tx) =>
        app.get(ProviderOperationService).dropUnopened(id, tx),
      );
      expect(
        await db.providerOperation.findFirst({
          where: { paymentId: id, kind: 'REFUND' },
        }),
      ).toMatchObject({ state: 'CREATED', nextCheckAt: expect.any(Date) });
    });

    it('from the middle: the month paid later moves closer, none of its days lost', async () => {
      const first = await paid();
      const { brandId } = first;
      const untilFirst = (await subscriptionOf(brandId)).paidUntil!;
      const second = await open(brandId);
      provider.pay(second.page, 'good');
      await notify(provider.webhook(second.page)).expect(200);
      const untilSecond = (await subscriptionOf(brandId)).paidUntil!;
      await asAdmin(
        `payments/${first.id}/refunds`,
        await command(first.id, 'MISTAKE'),
      ).expect(200);
      await finish(first.id);
      const { id, trialEndsAt, paidUntil, accessEndsAt } =
        await subscriptionOf(brandId);
      const until = new Date(
        trialEndsAt.getTime() + untilSecond.getTime() - untilFirst.getTime(),
      );
      expect(paidUntil).toEqual(until);
      expect(accessEndsAt).toEqual(until);
      expect(
        await db.subscriptionPeriod.findMany({ where: { subscriptionId: id } }),
      ).toMatchObject([
        { paymentId: second.id, startsAt: trialEndsAt, endsAt: until },
      ]);
    });

    it('after a change of the plan: the converted days go too', async () => {
      const { id, brandId } = await paid();
      const { trialEndsAt } = await subscriptionOf(brandId);
      await http()
        .post(`/brands/${brandId}/subscription/plan-change`)
        .set('Authorization', `Bearer ${owner}`)
        .send({ planCode: 'team' })
        .expect(201);
      expect(await preview(id)).toMatchObject({ amount: prices.master });
      await asAdmin(`payments/${id}/refunds`, await command(id)).expect(200);
      await finish(id);
      expect(await subscriptionOf(brandId)).toMatchObject({
        paidUntil: null,
        accessEndsAt: trialEndsAt,
      });
    });

    it('of the AI: the bigger pack first, then the months', async () => {
      const pay = async (opened: Opened) => {
        provider.pay(opened.page, 'good');
        await notify(provider.webhook(opened.page)).expect(200);
        return opened.id;
      };
      const brandId = await business();
      const pack = await pay(await askAi(brandId));
      const bigger = await pay(await askAi(brandId, 500));
      const sizes = async () =>
        (await db.aiAddonPeriod.findMany({ where: { brandId } })).map(
          ({ dialogs }) => dialogs,
        );
      expect(await sizes()).toEqual([500]);
      expect(await preview(bigger, 'MISTAKE')).toMatchObject({
        outcomes: [{ access: 'REMOVE', dialogs: { before: 500, after: 150 } }],
      });
      await asAdmin(
        `payments/${bigger}/refunds`,
        await command(bigger, 'MISTAKE'),
      ).expect(200);
      await finish(bigger);
      expect(await sizes()).toEqual([150]);

      const again = await askAi(brandId, 500);
      await asAdmin(
        `payments/${pack}/refunds`,
        await command(pack, 'MISTAKE'),
      ).expect(200);
      await finish(pack);
      expect(await sizes()).toEqual([]);
      expect(await paymentOf(again.id)).toMatchObject({
        status: 'CANCELED',
        failureReason: 'terms_changed',
      });
    });

    it('the answer is lost: the money goes back once', async () => {
      const { id } = await paid();
      const moved = provider.moved('refund');
      provider.loseNextAnswer();
      await asAdmin(`payments/${id}/refunds`, await command(id)).expect(200);
      expect(await refundsOf(id)).toMatchObject([{ state: 'PENDING' }]);
      await db.providerOperation.updateMany({
        where: { paymentId: id, kind: 'REFUND' },
        data: { createdAt: inMs(-HOUR) },
      });
      await finish(id);
      expect(await refundsOf(id)).toMatchObject([{ state: 'SUCCEEDED' }]);
      expect(provider.moved('refund')).toBe(moved + 1);
    });

    it('the provider never heard us: the job sends it again, once', async () => {
      const { id } = await paid();
      const moved = provider.moved('refund');
      const sent = await command(id);
      provider.goSilent();
      await asAdmin(`payments/${id}/refunds`, sent).expect(200);
      provider.hearAgain();
      expect(provider.moved('refund')).toBe(moved);
      await db.providerOperation.updateMany({
        where: { paymentId: id, kind: 'REFUND' },
        data: { createdAt: inMs(-HOUR) },
      });
      await finish(id);
      await finish(id);
      expect(await refundsOf(id)).toMatchObject([{ state: 'SUCCEEDED' }]);
      expect(provider.moved('refund')).toBe(moved + 1);
    });

    it('two administrators at once: one refund', async () => {
      const { id } = await paid();
      const moved = provider.moved('refund');
      const [one, other] = [await command(id), await command(id)];
      const answers = await Promise.all([
        asAdmin(`payments/${id}/refunds`, one),
        asAdmin(`payments/${id}/refunds`, other),
      ]);
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(await refundsOf(id)).toHaveLength(1);
      expect(provider.moved('refund')).toBe(moved + 1);
    });

    it('is refused: another amount without a comment, too much, not what was shown', async () => {
      const { id } = await paid();
      const sent = await command(id);
      const refused = async (change: object, code: string) => {
        const { body } = await asAdmin(`payments/${id}/refunds`, {
          ...sent,
          ...change,
        }).expect(409);
        expect(JSON.stringify(body)).toContain(code);
      };
      await refused({ amount: '1.00' }, 'BILLING_REFUND_COMMENT_REQUIRED');
      await refused(
        { amount: '9999.00', comment: 'много' },
        'BILLING_REFUND_TOO_BIG',
      );
      await refused({ shownAmount: '1.00' }, 'BILLING_REFUND_CHANGED');
      await refused({ access: 'KEEP' }, 'BILLING_REFUND_ACCESS_INVALID');
      expect(await refundsOf(id)).toHaveLength(0);
      await asAdmin(`payments/${id}/refunds/preview`, {
        reason: 'NOT_APPLIED',
        requestedOn: today(),
      }).expect(400);
      await http().post(`/admin/billing/payments/${id}/refunds`).expect(401);
      await http()
        .post(`/admin/billing/payments/${id}/refunds`)
        .set('Authorization', `Bearer ${owner}`)
        .send(sent)
        .expect(403);
    });

    it('in parts: the second one is not more than the rest', async () => {
      const { id, brandId } = await paid();
      const part = {
        ...(await command(id, 'OTHER')),
        amount: '10.00',
        access: 'KEEP',
        comment: 'скидка',
      };
      const { paidUntil, accessEndsAt } = await subscriptionOf(brandId);
      await asAdmin(`payments/${id}/refunds`, {
        ...part,
        shownEndsAfter: accessEndsAt.toISOString(),
      }).expect(200);
      await finish(id);
      expect((await subscriptionOf(brandId)).paidUntil).toEqual(paidUntil);
      const rest = (Number(prices.master) - 10).toFixed(2);
      expect(await preview(id, 'MISTAKE')).toMatchObject({
        refunded: '10.00',
        amount: rest,
        rest,
        outcomes: [{ access: 'REMOVE' }],
      });
    });

    it('made past us: written down before the news, nobody is alarmed', async () => {
      const { id, brandId, page } = await paid();
      const news = provider.refundOutside(page);
      const sent = {
        idempotencyKey: randomUUID(),
        amount: prices.master,
        refundedOn: today(),
        access: 'REMOVE',
      };
      await asAdmin(`payments/${id}/refunds/outside`, sent).expect(200);
      // The answer was lost, the button is pressed again.
      await asAdmin(`payments/${id}/refunds/outside`, sent).expect(200);
      await notify(news).expect(200);
      expect((await moneyOf(id)).at(-1)).toMatchObject({
        kind: 'REFUND',
        resolution: 'RECORDED',
      });
      expect(await refundsOf(id)).toMatchObject([
        { state: 'SUCCEEDED', refundTransactionId: expect.any(String) },
      ]);
      expect(await events(brandId, 'billing.payment-reversed')).toHaveLength(0);
      expect((await subscriptionOf(brandId)).paidUntil).toBeNull();
    });

    it('a dispute: the access is put in order once', async () => {
      const { id, brandId, page } = await paid();
      await notify(provider.dispute(page)).expect(200);
      const [money] = (await moneyOf(id)).slice(-1);
      const list = async () =>
        (
          await http()
            .get('/admin/billing/payments')
            .query({ unresolvedMoney: true, brandId, page: 1, pageSize: 10 })
            .set('Authorization', `Bearer ${admin}`)
            .expect(200)
        ).body.responseValue.items;
      expect(await list()).toMatchObject([
        {
          id,
          unresolvedMoney: [
            { id: money.id, kind: 'CHARGEBACK', actions: ['RECORD', 'CLOSE'] },
          ],
        },
      ]);
      const opened = await http()
        .get(`/admin/billing/payments/${id}`)
        .set('Authorization', `Bearer ${admin}`)
        .expect(200);
      expect(opened.body.responseValue).toMatchObject({
        id,
        card: { last4: expect.stringMatching(/^\d{4}$/) },
        unresolvedMoney: [{ id: money.id }],
      });
      const record = { idempotencyKey: randomUUID(), access: 'REMOVE' };
      await asAdmin(`money/${money.id}/record`, record).expect(200);
      await asAdmin(`money/${money.id}/record`, record).expect(200);
      expect(await list()).toEqual([]);
      expect(await refundsOf(id)).toHaveLength(1);
      expect((await subscriptionOf(brandId)).paidUntil).toBeNull();
      await asAdmin(`money/${money.id}/close`, { comment: 'поздно' }).expect(
        409,
      );
    });

    it('money that bought nothing: returned whole, applied or closed', async () => {
      const held = async () => {
        const left = await openNew();
        const other = await open(left.brandId, 'team');
        provider.pay(other.page, 'good');
        await notify(provider.webhook(other.page)).expect(200);
        provider.pay(left.page, 'good');
        await notify(provider.webhook(left.page)).expect(200);
        const money = await expectHeld(left, NotAppliedReason.SUPERSEDED);
        return { ...left, money };
      };
      const returned = await held();
      const { accessEndsAt } = await subscriptionOf(returned.brandId);
      await asAdmin(`money/${returned.money.id}/refund`, {
        idempotencyKey: randomUUID(),
      }).expect(200);
      await asAdmin(`money/${returned.money.id}/apply`).expect(409);
      await finish(returned.id);
      expect((await moneyOf(returned.id))[0]).toMatchObject({
        resolution: 'REFUNDED',
      });
      expect((await subscriptionOf(returned.brandId)).accessEndsAt).toEqual(
        accessEndsAt,
      );

      const applied = await held();
      await asAdmin(`money/${applied.money.id}/apply`).expect(200);
      expect(await paymentOf(applied.id)).toMatchObject({ status: 'PAID' });
      expect((await subscriptionOf(applied.brandId)).plan?.code).toBe('master');
      await asAdmin(`money/${applied.money.id}/apply`).expect(409);

      const closed = await held();
      await asAdmin(`money/${closed.money.id}/close`).expect(400);
      await asAdmin(`money/${closed.money.id}/close`, {
        comment: 'договорились',
      }).expect(200);
      expect((await moneyOf(closed.id))[0]).toMatchObject({
        resolution: 'CLOSED',
        note: 'договорились',
      });
    });

    it.each([
      ['apply', {}],
      ['close', { comment: 'договорились' }],
    ])(
      'held money, its return refused, then %s: nothing is left to look at',
      async (action, body) => {
        const opened = await openNew();
        const other = await open(opened.brandId, 'team');
        provider.pay(other.page, 'good');
        await notify(provider.webhook(other.page)).expect(200);
        provider.pay(opened.page, 'good');
        await notify(provider.webhook(opened.page)).expect(200);
        const money = await expectHeld(opened, NotAppliedReason.SUPERSEDED);
        const isTroubled = async () =>
          (await app.get(BillingDirectoryService).troubledPayments()).some(
            ({ payment }) => payment.id === opened.id,
          );
        provider.refundOutcome = OnlineOutcome.DECLINED;
        await asAdmin(`money/${money.id}/refund`, {
          idempotencyKey: randomUUID(),
        }).expect(200);
        provider.refundOutcome = OnlineOutcome.PENDING;
        expect(await isTroubled()).toBe(true);
        await asAdmin(`money/${money.id}/${action}`, body).expect(200);
        expect(await isTroubled()).toBe(false);
      },
    );

    it('the second money of a payment is only returned', async () => {
      const opened = await paid();
      provider.pay(opened.page, 'good');
      await notify(provider.webhook(opened.page)).expect(200);
      const money = await expectHeld(opened, NotAppliedReason.SECOND_PAYMENT);
      await asAdmin(`money/${money.id}/apply`).expect(409);
      await asAdmin(`money/${money.id}/refund`, {
        idempotencyKey: randomUUID(),
      }).expect(200);
      await finish(opened.id);
      expect((await subscriptionOf(opened.brandId)).paidUntil).not.toBeNull();
      expect(await preview(opened.id)).toMatchObject({
        refunded: '0.00',
        rest: prices.master,
      });
    });

    it('of a deleted business is returned as well', async () => {
      const opened = await openNew();
      await db.brand.update({
        where: { id: opened.brandId },
        data: { deletedAt: new Date() },
      });
      provider.pay(opened.page, 'good');
      await notify(provider.webhook(opened.page)).expect(200);
      const money = await expectHeld(opened, NotAppliedReason.BRAND_DELETED);
      await asAdmin(`money/${money.id}/refund`, {
        idempotencyKey: randomUUID(),
      }).expect(200);
      await finish(opened.id);
      expect((await moneyOf(opened.id))[0]).toMatchObject({
        resolution: 'REFUNDED',
      });
    });

    it('a payment made by hand is returned by hand, with a document', async () => {
      const brandId = await business();
      const { body } = await ask(brandId, 'master', 'MANUAL').expect(201);
      const { id } = (body.responseValue as Started).payment;
      await asAdmin(`payments/${id}/confirm`, {
        paidAt: new Date().toISOString(),
        method: 'BANK_TRANSFER',
      }).expect((response) => expect(response.status).toBeLessThan(300));
      const sent = await command(id);
      await asAdmin(`payments/${id}/refunds`, sent).expect(409);
      const { body: done } = await asAdmin(`payments/${id}/refunds`, {
        ...sent,
        reference: 'п/п 15',
      }).expect(200);
      expect(done.responseValue).toMatchObject({
        refundedAmount: prices.master,
        refunds: [{ state: 'SUCCEEDED', reference: 'п/п 15' }],
      });
      expect((await subscriptionOf(brandId)).paidUntil).toBeNull();
    });
  });

  describe('documents', () => {
    const list = async ({ brandId, id }: Opened) => {
      const { body } = await http()
        .get(`/brands/${brandId}/subscription/payments`)
        .set('Authorization', `Bearer ${owner}`)
        .expect(200);
      return body.responseValue.items.find(
        (item: { id: string }) => item.id === id,
      ).documents as { kind: string; subjectId: string; number: string }[];
    };
    const file = (
      { brandId, id }: Opened,
      kind = 'CONFIRMATION',
      subjectId = id,
    ) =>
      http()
        .get(
          `/brands/${brandId}/subscription/payments/${id}/documents/${kind}/${subjectId}`,
        )
        .set('Authorization', `Bearer ${owner}`);
    const stored = (paymentId: string) =>
      db.paymentDocument.findMany({
        where: { paymentId },
        orderBy: { kind: 'asc' },
      });
    const paid = async () => {
      const opened = await openNew();
      provider.pay(opened.page, 'good');
      await notify(provider.webhook(opened.page)).expect(200);
      return opened;
    };
    /** The job as if it were this moment; payments touched just now are not its business. */
    const store = (now: Date) =>
      app
        .get(PaymentDocumentService)
        .storeMissing(now, Date.now() + 10 * MINUTE);

    it('after a refund in part: the act says what is left, the refund has its paper', async () => {
      const opened = await paid();
      const [money] = await moneyOf(opened.id);
      await db.paymentRefund.create({
        data: {
          idempotencyKey: randomUUID(),
          paymentId: opened.id,
          transactionId: money.id,
          state: 'SUCCEEDED',
          reason: 'OTHER',
          access: 'KEEP',
          amount: '1.00',
          currency: money.currency,
          calculation: [],
          requestedOn: new Date(),
          finishedAt: new Date(),
        },
      });
      await store(inMs(60 * DAY));
      const papers = await stored(opened.id);
      expect(papers.map(({ kind }) => kind)).toEqual([
        'CONFIRMATION',
        'ACT',
        'REFUND',
      ]);
      const left = (Number(prices.master) - 1).toFixed(2).replace('.', ',');
      expect(JSON.stringify(papers[1].content)).toContain(left);
      // All of it goes back later: the act that was made stays in the list.
      await db.paymentRefund.create({
        data: {
          idempotencyKey: randomUUID(),
          paymentId: opened.id,
          transactionId: money.id,
          state: 'SUCCEEDED',
          reason: 'OTHER',
          access: 'KEEP',
          amount: (Number(prices.master) - 1).toFixed(2),
          currency: money.currency,
          calculation: [],
          requestedOn: new Date(),
          finishedAt: new Date(),
        },
      });
      expect((await list(opened)).map(({ number }) => number)).toEqual([
        expect.stringMatching(/^KL-\d+$/),
        expect.stringMatching(/-А$/),
        expect.stringMatching(/-В1$/),
        expect.stringMatching(/-В2$/),
      ]);
    });

    it('the confirmation is made once and stays as it was', async () => {
      const opened = await paid();
      expect(await list(opened)).toMatchObject([
        { kind: 'CONFIRMATION', subjectId: opened.id },
      ]);
      files.save.mockClear();
      files.delete.mockClear();
      const [first, second] = await Promise.all([file(opened), file(opened)]);
      expect([first.status, second.status]).toEqual([200, 200]);
      const [document, ...rest] = await stored(opened.id);
      expect(rest).toEqual([]);
      expect(
        files.save.mock.calls.length - files.delete.mock.calls.length,
      ).toBe(1);
      expect(first.body.responseValue.url).toContain(document.storageKey);
      expect(second.body.responseValue.url).toContain(document.storageKey);
      expect(document.sha256).toMatch(/^[0-9a-f]{64}$/);

      await db.brand.update({
        where: { id: opened.brandId },
        data: { legalName: 'Другое название' },
      });
      files.save.mockClear();
      await file(opened).expect(200);
      expect(files.save).not.toHaveBeenCalled();
      expect(JSON.stringify(document.content)).not.toContain('Другое');
    });

    it('nobody else opens it, and there is no act before the period is over', async () => {
      const opened = await paid();
      const other = await business();
      const { body } = await file({ ...opened, brandId: other }).expect(404);
      expect(JSON.stringify(body)).toContain('PAYMENT_DOCUMENT_NOT_FOUND');
      await file(opened, 'ACT').expect(404);
      await file(opened, 'NOTHING').expect(400);
      const admins = `/admin/billing/payments/${opened.id}/documents/CONFIRMATION/${opened.id}`;
      await http()
        .get(admins)
        .set('Authorization', `Bearer ${owner}`)
        .expect(403);
      await http()
        .get(admins)
        .set('Authorization', `Bearer ${admin}`)
        .expect(200);
    });

    it('the job makes what nobody has opened, one broken receipt stops nothing', async () => {
      const opened = await paid();
      const [money] = await moneyOf(opened.id);
      await db.providerTransaction.update({
        where: { id: money.id },
        data: { receiptUrl: 'https://receipts.example.test/1' },
      });
      receipts.read.mockRejectedValue(new Error('down'));
      await store(new Date());
      expect(await stored(opened.id)).toEqual([]);
      await store(inMs(2 * HOUR));
      expect(await stored(opened.id)).toMatchObject([{ kind: 'CONFIRMATION' }]);
      const { body } = await file(opened, 'RECEIPT', money.id).expect(502);
      expect(JSON.stringify(body)).toContain('PAYMENT_DOCUMENT_UNAVAILABLE');

      receipts.read.mockResolvedValue({
        bytes: Buffer.from('<p>receipt</p>'),
        mimeType: 'text/html; charset=utf-8',
      });
      await store(inMs(3 * HOUR));
      expect(await stored(opened.id)).toMatchObject([
        { kind: 'CONFIRMATION' },
        { kind: 'RECEIPT', subjectId: money.id, content: null },
      ]);

      await store(inMs(60 * DAY));
      expect((await stored(opened.id)).map(({ kind }) => kind)).toEqual([
        'CONFIRMATION',
        'ACT',
        'RECEIPT',
      ]);
      files.save.mockClear();
      expect(await store(inMs(60 * DAY))).toBe(0);
      expect(files.save).not.toHaveBeenCalled();
    });
  });

  describe('payment links', () => {
    const asAdmin = (path = '', body: object = {}) =>
      http()
        .post(`/admin/billing/payment-links${path}`)
        .set('Authorization', `Bearer ${admin}`)
        .send(body);
    const make = async (brandId: string, choice: object, amount: string) =>
      (
        await asAdmin('', {
          brandId,
          ...choice,
          expectedAmount: amount,
        }).expect(201)
      ).body.responseValue as { id: string; url: string };
    const plan = (planCode = 'master') => ({
      purpose: 'PLAN',
      planCode,
      billingPeriod: 'MONTH',
    });
    const forPlan = (brandId: string) => make(brandId, plan(), prices.master);
    const service = (title = 'Настройка под ключ') => ({
      purpose: 'OTHER',
      title,
      amount: '120.00',
    });
    const page = (what: string, { url }: { url: string }, more = {}) =>
      http()
        .post(`/public/payment-links/${what}`)
        .send({ token: new URL(url).hash.slice(1), ...more });
    const view = async (link: { url: string }, what = 'view') =>
      (await page(what, link).expect(200)).body.responseValue;
    const byLink = (linkId: string) =>
      db.subscriptionPayment.findMany({
        where: { linkId },
        orderBy: { createdAt: 'asc' },
      });
    const pay = async (link: { id: string; url: string }): Promise<Opened> => {
      const { body } = await page('pay', link).expect(200);
      const { nextAction } = body.responseValue as Started;
      const payment = (await byLink(link.id)).at(-1)!;
      const { expiresAt } = await operationOf(payment.id);
      return {
        id: payment.id,
        brandId: payment.brandId,
        page: { ref: nextAction.fields!.ref, expiresAt },
      };
    };

    it('the plan: seen, paid once, confirmed, by somebody we do not know', async () => {
      const brandId = await business();
      const { body } = await asAdmin('/preview', {
        brandId,
        ...plan(),
      }).expect(200);
      expect(body.responseValue).toMatchObject({
        amount: prices.master,
        currency: 'BYN',
        canPayOnline: true,
        active: null,
      });
      const link = await forPlan(brandId);
      const seen = await view(link);
      expect(seen).toMatchObject({
        state: 'READY',
        businessName: `Салон ${mark}`,
        terms: { purpose: 'PLAN', amount: prices.master },
        isChecking: false,
        failureReason: null,
        paymentNumber: null,
      });
      expect(+new Date(seen.endsAt)).toBeGreaterThan(+new Date(seen.startsAt));
      expect(JSON.stringify(seen)).not.toContain(brandId);
      expect(await byLink(link.id)).toEqual([]);
      await page('document', link).expect(404);

      const opened = await pay(link);
      // The page opened a minute ago is the same one.
      expect((await pay(link)).page).toEqual(opened.page);
      expect(await paymentOf(opened.id)).toMatchObject({
        createdByRole: 'PAYER',
        createdById: null,
      });
      provider.pay(opened.page, 'good');
      const paid = await view(link, 'check');
      expect(paid).toMatchObject({
        state: 'PAID',
        startsAt: seen.startsAt,
        endsAt: seen.endsAt,
      });
      expect(paid.paymentNumber).toMatch(/^KL-\d{6}$/);
      await expectPaid(opened);
      const { responseValue: file } = (await page('document', link).expect(200))
        .body;
      expect(file.url).toContain('https://files.example.test/');
      const again = await page('pay', link).expect(409);
      expect(JSON.stringify(again.body)).toContain('PAYMENT_LINK_NOT_ACTIVE');

      const list = await http()
        .get('/admin/billing/payment-links')
        .query({ brandId })
        .set('Authorization', `Bearer ${admin}`)
        .expect(200);
      expect(list.body.responseValue.items).toMatchObject([
        { id: link.id, state: 'PAID', url: null },
      ]);
      const history = await db.subscriptionEvent.findMany({
        where: { brandId, type: { in: ['PAYMENT_LINK_CREATED'] } },
      });
      expect(history).toHaveLength(1);
    });

    it('declined by the bank: the reason is shown and another try is possible', async () => {
      const link = await forPlan(await business());
      const first = await pay(link);
      provider.pay(first.page, 'empty');
      expect(await view(link, 'check')).toMatchObject({
        state: 'READY',
        failureReason: 'INSUFFICIENT_FUNDS',
      });
      const second = await pay(link);
      expect(second.id).not.toBe(first.id);
      provider.pay(second.page, 'good');
      await notify(provider.webhook(second.page)).expect(200);
      await expectPaid(second);
    });

    it('a service of ours: paid, the term is not touched, the money can go back', async () => {
      const brandId = await business();
      const link = await make(brandId, service(), '120.00');
      const other = await make(brandId, service('Обучение'), '120.00');
      const opened = await pay(link);
      const second = await pay(other);
      expect(await paymentOf(opened.id)).toMatchObject({
        status: 'PENDING',
        title: 'Настройка под ключ',
      });
      const before = await subscriptionOf(brandId);
      provider.pay(opened.page, 'good');
      await notify(provider.webhook(opened.page)).expect(200);
      expect(await paymentOf(opened.id)).toMatchObject({
        status: 'PAID',
        periodStart: null,
      });
      expect(await paymentOf(second.id)).toMatchObject({ status: 'PENDING' });
      expect(await subscriptionOf(brandId)).toMatchObject({
        paidUntil: before.paidUntil,
        accessEndsAt: before.accessEndsAt,
      });
      const today = new Date().toLocaleDateString('sv-SE', {
        timeZone: 'Europe/Minsk',
      });
      const admins = (path: string, body: object) =>
        http()
          .post(`/admin/billing/payments/${opened.id}/${path}`)
          .set('Authorization', `Bearer ${admin}`)
          .send(body)
          .expect(200);
      const question = { reason: 'REMAINDER', requestedOn: today };
      const { responseValue: counted } = (
        await admins('refunds/preview', question)
      ).body;
      expect(counted.rest).toBe('120.00');
      await admins('refunds', {
        ...question,
        idempotencyKey: randomUUID(),
        access: counted.outcomes[0].access,
        amount: '120.00',
        shownAmount: counted.amount,
        comment: 'Не понадобилось',
      });
      provider.settle();
      await db.providerOperation.updateMany({
        where: { paymentId: opened.id, kind: 'REFUND' },
        data: { nextCheckAt: inMs(-MINUTE) },
      });
      await cron.reconcile(new Date());
      expect(
        await db.paymentRefund.findMany({ where: { paymentId: opened.id } }),
      ).toMatchObject([{ state: 'SUCCEEDED' }]);
    });

    it('works no more: switched off, replaced, expired, unknown - the same answer', async () => {
      const brandId = await business();
      const first = await forPlan(brandId);
      const begun = await pay(first);
      const second = await forPlan(brandId);
      const nothing = await view(first);
      expect(nothing).toMatchObject({
        state: 'UNAVAILABLE',
        businessName: null,
        terms: null,
        expiresAt: null,
      });
      expect(await view({ url: `https://x/pay#${'0'.repeat(64)}` })).toEqual(
        nothing,
      );
      expect(await paymentOf(begun.id)).toMatchObject({
        status: 'CANCELED',
        failureReason: 'replaced',
      });
      // Money that comes by the page opened before is still good: the plan is the same.
      provider.pay(begun.page, 'good');
      await notify(provider.webhook(begun.page)).expect(200);
      await expectPaid(begun);
      expect(await view(second)).toEqual(nothing);

      const third = await make(brandId, service(), '120.00');
      const open = await pay(third);
      await asAdmin(`/${third.id}/revoke`).expect(200);
      expect(await paymentOf(open.id)).toMatchObject({
        status: 'CANCELED',
        failureReason: 'link_revoked',
      });
      expect(await view(third)).toEqual(nothing);
      const fourth = await make(brandId, service(), '120.00');
      await db.paymentLink.update({
        where: { id: fourth.id },
        data: { expiresAt: inMs(-MINUTE) },
      });
      expect(await view(fourth)).toEqual(nothing);
      await page('pay', fourth).expect(409);
    });

    it('two payers at once: one payment, the second money is only returned', async () => {
      const link = await make(await business(), service(), '120.00');
      const first = await pay(link);
      provider.expire(first.page);
      await cron.reconcile(inMs(3 * MINUTE));
      expect(await paymentOf(first.id)).toMatchObject({ status: 'EXPIRED' });
      const second = await pay(link);
      provider.pay(first.page, 'good');
      await notify(provider.webhook(first.page)).expect(200);
      expect(await paymentOf(first.id)).toMatchObject({ status: 'PAID' });
      provider.pay(second.page, 'good');
      await notify(provider.webhook(second.page)).expect(200);
      expect(await moneyOf(second.id)).toMatchObject([
        { decision: 'NOT_APPLIED', reason: 'SECOND_PAYMENT' },
      ]);
      expect(await view(link)).toMatchObject({ state: 'PAID' });
    });

    it('pressed at once by several people: one payment', async () => {
      const link = await forPlan(await business());
      const answers = await Promise.all([1, 2, 3].map(() => page('pay', link)));
      expect(answers.map(({ status }) => status)).toContain(200);
      for (const { status, body } of answers)
        if (status !== 200)
          expect(JSON.stringify(body)).toContain('PAYMENT_OPENING');
      expect(await byLink(link.id)).toHaveLength(1);
    });

    it('the request of the owner stays while somebody opens the page and is closed by the money', async () => {
      const brandId = await business();
      const { body } = await ask(brandId, 'master', 'MANUAL').expect(201);
      const { id: requestId } = (body.responseValue as Started).payment;
      const link = await forPlan(brandId);
      const opened = await pay(link);
      expect(await paymentOf(requestId)).toMatchObject({ status: 'PENDING' });
      provider.pay(opened.page, 'good');
      await notify(provider.webhook(opened.page)).expect(200);
      await expectPaid(opened);
      expect(await paymentOf(requestId)).toMatchObject({
        status: 'CANCELED',
        failureReason: 'paid_otherwise',
      });
    });

    it('the owner pays: the link and the page opened by it are closed', async () => {
      const brandId = await business();
      const link = await forPlan(brandId);
      const byPayer = await pay(link);
      const byOwner = await open(brandId);
      expect(await paymentOf(byPayer.id)).toMatchObject({ status: 'PENDING' });
      provider.pay(byOwner.page, 'good');
      await notify(provider.webhook(byOwner.page)).expect(200);
      expect(await paymentOf(byPayer.id)).toMatchObject({
        status: 'CANCELED',
        failureReason: 'paid_otherwise',
      });
      expect(await view(link)).toMatchObject({ state: 'UNAVAILABLE' });
      provider.pay(byPayer.page, 'good');
      await notify(provider.webhook(byPayer.page)).expect(200);
      expect(await moneyOf(byPayer.id)).toMatchObject([
        { decision: 'NOT_APPLIED', reason: 'SUPERSEDED' },
      ]);
    });

    it('the owner and the payer enter their cards at once: one of them is refused before the charge', async () => {
      const allow = async (id: string, uid: string) => {
        const { id: operationId, amount, currency } = await operationOf(id);
        return app
          .get(PreAuthorizationService)
          .allow(
            { operationId, uid, amount, currency, isTest: true },
            provider,
          );
      };
      const brandId = await business();
      const byPayer = await pay(await forPlan(brandId));
      const byOwner = await open(brandId);
      const uid = randomUUID();
      expect(await allow(byOwner.id, uid)).toBe(true);
      expect(await allow(byPayer.id, randomUUID())).toBe(false);
      provider.pay(byOwner.page, 'empty', { uid });
      await notify(provider.webhook(byOwner.page)).expect(200);
      expect(await allow(byPayer.id, randomUUID())).toBe(true);
    });

    it('another plan switches it off; money that comes later is seen as held until somebody decides', async () => {
      const brandId = await business();
      const link = await forPlan(brandId);
      const opened = await pay(link);
      await http()
        .put(`/admin/billing/subscriptions/${brandId}/plan`)
        .set('Authorization', `Bearer ${admin}`)
        .send({
          planCode: 'team',
          billingPeriod: 'MONTH',
          convertRemaining: true,
          reason: 'Попросили',
        })
        .expect(200);
      expect(await paymentOf(opened.id)).toMatchObject({
        status: 'CANCELED',
        failureReason: 'plan_changed',
      });
      expect(await view(link)).toMatchObject({ state: 'UNAVAILABLE' });
      provider.pay(opened.page, 'good');
      await notify(provider.webhook(opened.page)).expect(200);
      const money = await expectHeld(opened, NotAppliedReason.SUPERSEDED);
      expect(await view(link)).toMatchObject({ state: 'HELD' });
      await http()
        .post(`/admin/billing/money/${money.id}/refund`)
        .set('Authorization', `Bearer ${admin}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(200);
      provider.settle();
      await db.providerOperation.updateMany({
        where: { paymentId: opened.id, kind: 'REFUND' },
        data: { nextCheckAt: inMs(-MINUTE) },
      });
      await cron.reconcile(new Date());
      expect(await view(link)).toMatchObject({ state: 'UNAVAILABLE' });
    });

    it('the AI: a pack, then a bigger one not longer than the first paid month', async () => {
      const { brandId } = await openNew();
      const ai = async (dialogs: number, amount: string) =>
        make(
          brandId,
          { purpose: 'AI_CLIENT_BOOKING', dialogs, billingPeriod: 'MONTH' },
          amount,
        );
      const priceOf = async (dialogs: number) =>
        (
          await asAdmin('/preview', {
            brandId,
            purpose: 'AI_CLIENT_BOOKING',
            dialogs,
            billingPeriod: 'MONTH',
          }).expect(200)
        ).body.responseValue as { amount: string; expiresAt: string };
      const buy = async (dialogs: number) => {
        const link = await ai(dialogs, (await priceOf(dialogs)).amount);
        const opened = await pay(link);
        provider.pay(opened.page, 'good');
        await notify(provider.webhook(opened.page)).expect(200);
        expect(await view(link)).toMatchObject({ state: 'PAID' });
      };
      const sizes = async () =>
        (await db.aiAddonPeriod.findMany({ where: { brandId } })).map(
          ({ dialogs }) => dialogs,
        );
      await buy(150);
      expect(await sizes()).toEqual([150]);
      const month = await db.aiAddonPeriod.findFirstOrThrow({
        where: { brandId },
      });
      const { expiresAt } = await priceOf(500);
      expect(+new Date(expiresAt)).toBeLessThanOrEqual(+month.endsAt);
      expect(+new Date(expiresAt)).toBeGreaterThan(Date.now());
      await buy(500);
      expect(await sizes()).toEqual([500]);
    });

    it('what it promised is not sold any more: another price, a suspension, another plan', async () => {
      const brandId = await business();
      const link = await forPlan(brandId);
      await db.paymentLink.update({
        where: { id: link.id },
        data: { amount: '1.00' },
      });
      expect(await view(link)).toMatchObject({ state: 'UNAVAILABLE' });
      const { body } = await page('pay', link).expect(409);
      expect(JSON.stringify(body)).toContain('PAYMENT_LINK_NOT_ACTIVE');

      const own = await make(brandId, service(), '120.00');
      await db.subscription.update({
        where: { brandId },
        data: { suspendedAt: new Date() },
      });
      expect(await view(own)).toMatchObject({ state: 'UNAVAILABLE' });
      await db.subscription.update({
        where: { brandId },
        data: { suspendedAt: null },
      });
      expect(await view(own)).toMatchObject({ state: 'READY' });
    });

    it('is made by administrators only and for the price they have seen', async () => {
      const brandId = await business();
      await http()
        .post('/admin/billing/payment-links')
        .set('Authorization', `Bearer ${owner}`)
        .send({ brandId, ...plan(), expectedAmount: prices.master })
        .expect(403);
      const { body } = await asAdmin('', {
        brandId,
        ...plan(),
        expectedAmount: '1.00',
      }).expect(409);
      expect(JSON.stringify(body)).toContain('PAYMENT_QUOTE_CHANGED');
      await asAdmin('', {
        brandId,
        purpose: 'OTHER',
        expectedAmount: '1.00',
      }).expect(400);
    });
  });

  describe('«may I take this money?»', () => {
    const question = async (id: string, differs = {}) => {
      const { id: operationId, amount, currency } = await operationOf(id);
      return {
        operationId,
        uid: randomUUID(),
        amount,
        currency,
        isTest: true,
        ...differs,
      };
    };
    const allow = async (id: string, differs = {}) =>
      app
        .get(PreAuthorizationService)
        .allow(await question(id, differs), provider);

    it('yes: from now on the payment is left alone', async () => {
      const opened = await openNew();
      expect(await allow(opened.id)).toBe(true);
      const { body } = await act(opened.brandId, opened.id, 'cancel').expect(
        409,
      );
      expect(JSON.stringify(body)).toContain('PAYMENT_IN_PROGRESS');
      await ask(opened.brandId, 'team').expect(409);
    });

    it('yes to one card only: a second tab with the same page gets a no', async () => {
      const opened = await openNew();
      const uid = randomUUID();
      expect(await allow(opened.id, { uid })).toBe(true);
      expect(await allow(opened.id, { uid })).toBe(true);
      expect(await allow(opened.id)).toBe(false);
    });

    it('the refused second tab does not close the payment of the first', async () => {
      const opened = await openNew();
      const uid = randomUUID();
      expect(await allow(opened.id, { uid })).toBe(true);
      provider.pay(opened.page, 'empty');
      await notify(provider.webhook(opened.page)).expect(200);
      expect(await paymentOf(opened.id)).toMatchObject({ status: 'PENDING' });
      provider.pay(opened.page, 'good', { uid });
      await notify(provider.webhook(opened.page)).expect(200);
      await expectPaid(opened);
    });

    it('a refusal by the bank after a yes ends the payment at once', async () => {
      const opened = await openNew();
      const uid = randomUUID();
      expect(await allow(opened.id, { uid })).toBe(true);
      provider.pay(opened.page, 'empty', { uid });
      await notify(provider.webhook(opened.page)).expect(200);
      expect(await paymentOf(opened.id)).toMatchObject({ status: 'FAILED' });
    });

    it('no: the shop that asks is not the one of the page', async () => {
      const opened = await openNew();
      expect(
        await app
          .get(PreAuthorizationService)
          .allow(await question(opened.id), bepaid.provider),
      ).toBe(false);
    });

    it('no: closed, suspended, another amount, unknown', async () => {
      const opened = await openNew();
      expect(await allow(opened.id, { amount: new Prisma.Decimal(1) })).toBe(
        false,
      );
      expect(await allow(opened.id, { operationId: randomUUID() })).toBe(false);
      await db.subscription.update({
        where: { brandId: opened.brandId },
        data: { suspendedAt: new Date() },
      });
      expect(await allow(opened.id)).toBe(false);
      await db.subscription.update({
        where: { brandId: opened.brandId },
        data: { suspendedAt: null },
      });
      await act(opened.brandId, opened.id, 'cancel').expect(201);
      expect(await allow(opened.id)).toBe(false);
    });

    it('at the moment of «Отменить»: either closed or being paid, never both', async () => {
      for (let round = 0; round < 5; round++) {
        const opened = await openNew();
        const [allowed, canceled] = await Promise.all([
          allow(opened.id),
          act(opened.brandId, opened.id, 'cancel'),
        ]);
        expect([allowed, canceled.status]).toEqual(
          allowed ? [true, 409] : [false, 201],
        );
      }
    });
  });

  describe('the address for notifications', () => {
    it('believes nobody without a signature', async () => {
      const opened = await openNew();
      provider.pay(opened.page, 'good');
      const { body } = provider.webhook(opened.page);
      await notify({ body, headers: { 'x-fake-signature': 'no' } }).expect(403);
      expect(await paymentOf(opened.id)).toMatchObject({ status: 'PENDING' });
    });

    it('does not exist for a provider we do not have', async () => {
      const opened = await openNew();
      await notify(provider.webhook(opened.page), 'nobody').expect(404);
    });
  });

  describe('bePaid, in memory behind its real addresses', () => {
    const openThere = async () => {
      vi.spyOn(provider, 'supports').mockReturnValue(false);
      vi.spyOn(globalThis, 'fetch').mockImplementation(bepaid.fetch);
      const brandId = await business();
      const { body } = await ask(brandId).expect(201);
      const { payment, nextAction } = body.responseValue as Started;
      expect(nextAction).toMatchObject({
        type: 'REDIRECT',
        url: expect.stringContaining('https://checkout.bepaid.by/'),
      });
      const operation = await operationOf(payment.id);
      const page = {
        ref: operation.externalRef!,
        expiresAt: operation.expiresAt,
      } as OpenedPage;
      return { brandId, id: payment.id, page, operation };
    };

    it('asks, takes the money, tells us; later comes a dispute', async () => {
      const opened = await openThere();
      const { operation, page } = opened;
      const question = {
        uid: randomUUID(),
        amount: operation.amount.mul(100).toNumber(),
        currency: operation.currency,
        tracking_id: operation.id,
        test: true,
      };
      const verify = (password: string) =>
        http()
          .post('/public/billing/webhooks/bepaid/verify')
          .auth(BEPAID_TEST_SETTINGS.shopId, password)
          .send(question);
      await verify('stranger').expect(401);
      const { text } = await verify(BEPAID_TEST_SETTINGS.secretKey).expect(200);
      expect(JSON.parse(text)).toMatchObject({ code: 0, uid: question.uid });

      bepaid.pay(page, 'good');
      const { body, headers } = bepaid.webhook(page);
      const changed = Buffer.from(body.toString().replace('BYN', 'USD'));
      await notify({ body: changed, headers }, 'bepaid').expect(401);
      await notify({ body, headers }, 'bepaid').expect(200);
      await expectPaid(opened);

      await notify(bepaid.dispute(page), 'bepaid').expect(200);
      expect((await moneyOf(opened.id)).map(({ kind }) => kind)).toEqual([
        'PAYMENT',
        'CHARGEBACK',
      ]);
    });

    it('refuses a card: the next try is a new page', async () => {
      const { id, page } = await openThere();
      bepaid.pay(page, 'empty');
      await notify(bepaid.webhook(page), 'bepaid').expect(200);
      expect(await paymentOf(id)).toMatchObject({ status: 'FAILED' });
    });
  });
});
