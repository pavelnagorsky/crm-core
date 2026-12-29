import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { OnlineOutcome } from '../../../online/enums/online-outcome.enum.js';
import { PaymentPageState } from '../../../online/enums/payment-page-state.enum.js';
import { OnlineTransactionKind } from '../../../online/enums/online-transaction-kind.enum.js';
import { OpenPageCommand } from '../../../online/interfaces/open-page-command.interface.js';
import { describeOnlineProvider } from '../../../online/testing/describe-online-provider.js';
import { JsonObject } from '../mapping/json-reader.js';
import { BEPAID_TEST_SETTINGS, BepaidStand } from '../testing/bepaid-stand.js';

function createStand(): BepaidStand {
  const stand = new BepaidStand();
  vi.stubGlobal('fetch', stand.fetch);
  return stand;
}

const PAGE = { ref: 't', expiresAt: new Date('2026-12-29T18:00:00Z') };

afterEach(() => vi.unstubAllGlobals());

describeOnlineProvider('bePaid', createStand);

describe('BepaidPaymentProvider', () => {
  const command = (over: Partial<OpenPageCommand> = {}): OpenPageCommand => ({
    operationId: 'operation-1',
    amount: new Prisma.Decimal('59.00'),
    currency: 'BYN',
    description: 'Klendo',
    expiresAt: new Date('2026-12-29T18:00:00Z'),
    returnUrl: 'https://klendo.test/return',
    notifyUrl: 'https://api.klendo.test/notify',
    preAuthorizeUrl: 'https://api.klendo.test/verify',
    payerEmail: null,
    saveCard: false,
    ...over,
  });

  it('asks for a page that takes one try by card and asks us first', async () => {
    const stand = createStand();
    await stand.provider.openPage(command());
    const [{ url, headers, body }] = stand.requests;
    expect(url).toBe('https://checkout.bepaid.by/ctp/api/checkouts');
    expect(headers.get('X-API-Version')).toBe('2');
    expect(headers.get('Authorization')).toBe(
      `Basic ${Buffer.from('1000:test-secret').toString('base64')}`,
    );
    expect(body.checkout).toEqual({
      test: true,
      transaction_type: 'payment',
      attempts: 1,
      order: {
        amount: 5900,
        currency: 'BYN',
        description: 'Klendo',
        tracking_id: 'operation-1',
        expired_at: '2026-12-29T18:00:00.000Z',
      },
      settings: expect.objectContaining({
        notification_url: 'https://api.klendo.test/notify',
        verification_url: 'https://api.klendo.test/verify',
        save_card_toggle: { display: false },
      }),
      payment_method: { types: ['credit_card'] },
    });
  });

  it('asks to save the card only with a consent', async () => {
    const stand = createStand();
    await stand.provider.openPage(command({ saveCard: true }));
    const { order } = stand.requests[0].body.checkout as JsonObject;
    expect(order).toMatchObject({
      additional_data: { contract: ['recurring', 'card_on_file'] },
    });
  });

  it('refuses a page on another site', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({
        checkout: { token: 't', redirect_url: 'https://evil.test/pay' },
      }),
    );
    const { provider } = new BepaidStand();
    await expect(provider.openPage(command())).rejects.toThrow('another site');
  });

  it('does not believe a page of another shop', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({ checkout: { shop_id: 2, finished: true } }),
    );
    expect(await new BepaidStand().provider.fetchPage(PAGE)).toEqual({
      state: PaymentPageState.UNKNOWN,
      transactions: [],
    });
  });

  it.each([500, 502, 429, 408, 409])(
    'does not take an answer %i for a refusal of a charge',
    async (status) => {
      vi.stubGlobal('fetch', async () => Response.json({}, { status }));
      const { savedCards } = new BepaidStand().provider;
      const { outcome } = await savedCards.charge({
        operationId: randomUUID(),
        savedCardRef: 'card',
        amount: new Prisma.Decimal(1),
        currency: 'BYN',
        description: 'Klendo',
        notifyUrl: 'https://api.klendo.test/notify',
        afterDecline: false,
        isRepeat: false,
      });
      expect(outcome).toBe(OnlineOutcome.UNKNOWN);
    },
  );

  const answers = (body: object | string, status = 200) =>
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(typeof body === 'string' ? body : JSON.stringify(body), {
          status,
        }),
    );
  const row = (over: object) => ({
    uid: 'u-1',
    type: 'payment',
    status: 'successful',
    amount: 5900,
    currency: 'BYN',
    tracking_id: 'operation-1',
    test: true,
    ...over,
  });
  const PAYMENT = {
    operationId: 'operation-1',
    kind: OnlineTransactionKind.PAYMENT,
    paymentUid: null,
  };
  const { provider: bepaid } = new BepaidStand();

  describe('a wrong request', () => {
    const refund = (isRepeat: boolean) =>
      bepaid.refunds.start({
        operationId: 'operation-2',
        paymentUid: 'u-1',
        amount: new Prisma.Decimal(1),
        currency: 'BYN',
        reason: 'По заявлению клиента',
        isRepeat,
      });

    it('is a refusal the first time and nothing after a lost answer', async () => {
      answers({ message: 'wrong' }, 422);
      expect((await refund(false)).outcome).toBe(OnlineOutcome.DECLINED);
      expect((await refund(true)).outcome).toBe(OnlineOutcome.UNKNOWN);
    });

    it.each([
      ['a page of a proxy', '<html>'],
      ['a duplicate', { response: { code: 'E.1018' } }],
      ['a transaction we cannot read', { transaction: { uid: 'u-9' } }],
    ])('is not a refusal with %s', async (_, body) => {
      answers(body, 422);
      expect((await refund(false)).outcome).toBe(OnlineOutcome.UNKNOWN);
    });
  });

  describe('search by our id', () => {
    it.each([
      ['a page of a proxy', '<html>', 404],
      ['a broken answer', '{"transactions": [', 200],
      ['another shape', { transactions: {} }, 200],
      ['an error', { message: 'later' }, 503],
      ['a row we cannot read', { transactions: [row({ type: 'new' })] }, 200],
    ])('does not say «never happened» after %s', async (_, body, status) => {
      answers(body, status);
      await expect(bepaid.findOperation(PAYMENT)).rejects.toThrow();
    });

    it('takes the payment, not a refund with the same id', async () => {
      answers({
        transactions: [row({ uid: 'r-1', type: 'refund' }), row({})],
      });
      expect((await bepaid.findOperation(PAYMENT))?.uid).toBe('u-1');
    });

    it('prefers money that may still move to a refusal', async () => {
      answers({
        transactions: [
          row({ uid: 'no', status: 'failed', code: 'F.0114' }),
          row({ uid: 'maybe', status: 'incomplete' }),
        ],
      });
      expect((await bepaid.findOperation(PAYMENT))?.uid).toBe('maybe');
    });
  });

  it('does not believe that nobody paid on a finished page without a transaction', async () => {
    answers({
      checkout: { shop_id: 1000, finished: true, expired: false },
    });
    expect((await bepaid.fetchPage(PAGE)).state).toBe(PaymentPageState.UNKNOWN);
  });

  it('asks for nothing outside of its own addresses', async () => {
    const stand = createStand();
    await expect(stand.provider.findTransaction('..')).rejects.toThrow();
    expect(stand.requests).toHaveLength(0);
  });

  describe('question before a charge', () => {
    const authorization = `Basic ${Buffer.from(`${BEPAID_TEST_SETTINGS.shopId}:${BEPAID_TEST_SETTINGS.secretKey}`).toString('base64')}`;
    const body = Buffer.from(
      JSON.stringify({
        uid: 'u-1',
        status: 'incomplete',
        amount: 5900,
        currency: 'BYN',
        tracking_id: 'operation-1',
        test: true,
      }),
    );
    const { preAuthorize } = bepaid;

    it('is read with the keys of the shop only', () => {
      expect(
        preAuthorize.read({ body, headers: { authorization } }),
      ).toMatchObject({
        genuine: true,
        question: { operationId: 'operation-1', uid: 'u-1', isTest: true },
      });
      expect(
        preAuthorize.read({ body, headers: { authorization: 'Basic eDp5' } }),
      ).toMatchObject({ genuine: false, reply: { status: 401 } });
      expect(preAuthorize.read({ body, headers: {} }).genuine).toBe(false);
    });

    it('tells an unreadable question from a stranger', () => {
      const changed = Buffer.from('{"new":"format"}');
      expect(
        preAuthorize.read({ body: changed, headers: { authorization } }),
      ).toEqual({ genuine: true, question: null });
      expect(preAuthorize.reply(null, false).status).toBe(200);
    });

    it('is answered by code 0 or 1', () => {
      const reading = preAuthorize.read({ body, headers: { authorization } });
      if (!reading.genuine) throw new Error('not genuine');
      const { question } = reading;
      const answer = (allowed: boolean) =>
        JSON.parse(preAuthorize.reply(question, allowed).body) as JsonObject;
      expect(answer(true)).toMatchObject({ code: 0, uid: 'u-1', amount: 5900 });
      expect(answer(false)).toMatchObject({ code: 1, uid: 'u-1' });
    });
  });

  it('reads the notification of a page nobody paid on', () => {
    const { provider } = new BepaidStand();
    const request = BepaidStand.signed({
      token: 't',
      order: { tracking_id: 'operation-1' },
      gateway_response: null,
      expired: true,
      status: 'error',
    });
    expect(provider.readWebhook(request)).toMatchObject({
      genuine: true,
      operationId: 'operation-1',
    });
  });
});
