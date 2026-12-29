import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { OnlineDeclineReason } from '../enums/online-decline-reason.enum.js';
import { OnlineOutcome } from '../enums/online-outcome.enum.js';
import { OnlineTransactionKind } from '../enums/online-transaction-kind.enum.js';
import { PaymentPageState } from '../enums/payment-page-state.enum.js';
import { OnlineTransaction } from '../interfaces/online-transaction.interface.js';
import { OperationRef } from '../interfaces/operation-ref.interface.js';
import { OpenPageCommand } from '../interfaces/open-page-command.interface.js';
import { ProviderStand } from './provider-stand.interface.js';

const money = (value: string) => new Prisma.Decimal(value);

/** What billing relies on, whoever takes the money. A provider is ready when it passes. */
export function describeOnlineProvider(
  name: string,
  createStand: () => ProviderStand,
): void {
  describe(`online provider: ${name}`, () => {
    let stand: ProviderStand;

    beforeEach(() => {
      stand = createStand();
    });

    const command = (over: Partial<OpenPageCommand> = {}): OpenPageCommand => ({
      operationId: randomUUID(),
      amount: money('59.00'),
      currency: stand.sale.currency,
      description: 'Klendo, тариф «Команда», месяц',
      expiresAt: new Date(Date.now() + 3 * 3_600_000),
      returnUrl: 'https://klendo.test/return',
      notifyUrl: 'https://api.klendo.test/notify',
      preAuthorizeUrl: 'https://api.klendo.test/verify',
      payerEmail: 'owner@example.com',
      saveCard: false,
      ...over,
    });

    const payment = (operationId: string): OperationRef => ({
      operationId,
      kind: OnlineTransactionKind.PAYMENT,
      paymentUid: null,
    });

    const paid = async (
      over: Partial<OpenPageCommand> = {},
    ): Promise<OnlineTransaction> => {
      const page = await stand.provider.openPage(command(over));
      stand.pay(page, 'good');
      const { transactions } = await stand.provider.fetchPage(page);
      return transactions[0];
    };

    it('takes its own country and currency only', () => {
      expect(stand.provider.supports(stand.sale)).toBe(true);
      expect(stand.provider.supports({ ...stand.sale, currency: 'XXX' })).toBe(
        false,
      );
      expect(
        stand.provider.supports({ ...stand.sale, countryCode: 'XX' }),
      ).toBe(false);
    });

    describe('page', () => {
      it('is open and without money until somebody pays', async () => {
        const page = await stand.provider.openPage(command());
        expect(page.action.url).toMatch(/^https:/);
        expect(await stand.provider.fetchPage(page)).toEqual({
          state: PaymentPageState.OPEN,
          transactions: [],
        });
      });

      it.each(['59.00', '0.01', '45.50', '1090.00'])(
        'reports %s exactly as asked',
        async (amount) => {
          const operationId = randomUUID();
          expect(await paid({ operationId, amount: money(amount) })).toEqual(
            expect.objectContaining({
              operationId,
              kind: OnlineTransactionKind.PAYMENT,
              outcome: OnlineOutcome.SUCCEEDED,
              currency: stand.sale.currency,
              isTest: stand.provider.isTest,
              paidAt: expect.any(Date),
              decline: null,
            }),
          );
          const again = await stand.provider.findOperation(
            payment(operationId),
          );
          expect(again?.amount.toFixed(2)).toBe(amount);
        },
      );

      it('names a refusal in our words', async () => {
        const page = await stand.provider.openPage(command());
        stand.pay(page, 'empty');
        const { transactions } = await stand.provider.fetchPage(page);
        expect(transactions[0]).toMatchObject({
          outcome: OnlineOutcome.DECLINED,
          decline: {
            reason: OnlineDeclineReason.INSUFFICIENT_FUNDS,
            canRetry: true,
          },
        });
        expect(stand.moved('payment')).toBe(0);
      });

      it('closes without money when nobody paid in time', async () => {
        const page = await stand.provider.openPage(command());
        stand.expire(page);
        expect(await stand.provider.fetchPage(page)).toEqual({
          state: PaymentPageState.CLOSED,
          transactions: [],
        });
      });

      it('gives no card to charge without a consent', async () => {
        expect((await paid({ saveCard: false })).savedCardRef).toBeNull();
      });
    });

    describe('no answer', () => {
      it('never looks like a refusal or like nothing', async () => {
        const page = await stand.provider.openPage(command());
        stand.goSilent();
        await expect(stand.provider.openPage(command())).rejects.toThrow();
        expect((await stand.provider.fetchPage(page)).state).toBe(
          PaymentPageState.UNKNOWN,
        );
        await expect(
          stand.provider.findOperation(payment(randomUUID())),
        ).rejects.toThrow();
        await expect(stand.provider.findTransaction('any')).rejects.toThrow();
      });

      it('differs from an operation nobody has heard of', async () => {
        expect(
          await stand.provider.findOperation(payment(randomUUID())),
        ).toBeNull();
      });
    });

    describe('notification', () => {
      const notified = async () => {
        const operationId = randomUUID();
        const page = await stand.provider.openPage(command({ operationId }));
        stand.pay(page, 'good');
        return { operationId, request: stand.webhook(page) };
      };

      it('names the operation', async () => {
        const { operationId, request } = await notified();
        expect(stand.provider.readWebhook(request)).toMatchObject({
          genuine: true,
          operationId,
          reply: { status: 200 },
        });
      });

      it('leads to a dispute and to the payment it is about', async () => {
        const page = await stand.provider.openPage(command());
        stand.pay(page, 'good');
        const { transactions } = await stand.provider.fetchPage(page);
        const reading = stand.provider.readWebhook(stand.dispute(page));
        if (!reading.genuine) throw new Error('not genuine');
        expect(
          await stand.provider.findTransaction(reading.transactionUid!),
        ).toMatchObject({
          kind: OnlineTransactionKind.CHARGEBACK,
          parentUid: transactions[0].uid,
        });
      });

      it('is refused when a byte differs or nobody signed it', async () => {
        const { request } = await notified();
        const changed = Buffer.from(request.body);
        changed[changed.length - 2] ^= 1;
        for (const forged of [
          { ...request, body: changed },
          { ...request, headers: {} },
        ]) {
          const reading = stand.provider.readWebhook(forged);
          expect(reading.genuine).toBe(false);
          expect(reading.reply.status).toBeGreaterThanOrEqual(400);
        }
      });
    });

    describe('refund', () => {
      const refund = (of: OnlineTransaction, amount: string) => ({
        operationId: randomUUID(),
        paymentUid: of.uid,
        amount: money(amount),
        currency: of.currency,
        reason: 'По заявлению клиента',
        isRepeat: false,
      });
      const refundRef = (
        { operationId }: { operationId: string },
        { uid }: OnlineTransaction,
      ): OperationRef => ({
        operationId,
        kind: OnlineTransactionKind.REFUND,
        paymentUid: uid,
      });

      it('returns the money and points to the payment', async ({ skip }) => {
        const { refunds } = stand.provider;
        if (!refunds) return skip();
        const done = await paid();
        const asked = refund(done, '59.00');
        const { outcome } = await refunds.start(asked);
        expect([OnlineOutcome.SUCCEEDED, OnlineOutcome.PENDING]).toContain(
          outcome,
        );
        stand.settle();
        const returned = await stand.provider.findOperation(
          refundRef(asked, done),
        );
        expect(returned).toMatchObject({
          kind: OnlineTransactionKind.REFUND,
          outcome: OnlineOutcome.SUCCEEDED,
          parentUid: done.uid,
          operationId: asked.operationId,
        });
        expect(returned?.uid).not.toBe(done.uid);
      });

      it('is unknown while the provider is silent', async ({ skip }) => {
        const { refunds } = stand.provider;
        if (!refunds) return skip();
        const asked = refund(await paid(), '59.00');
        stand.goSilent();
        expect((await refunds.start(asked)).outcome).toBe(
          OnlineOutcome.UNKNOWN,
        );
      });

      it('returns a payment in parts, never above it', async ({ skip }) => {
        const { refunds } = stand.provider;
        if (!refunds?.partial) return skip();
        const done = await paid();
        for (const part of ['20.00', '39.00']) {
          const { outcome } = await refunds.start(refund(done, part));
          expect(outcome).not.toBe(OnlineOutcome.DECLINED);
          stand.settle();
        }
        expect((await refunds.start(refund(done, '0.01'))).outcome).toBe(
          OnlineOutcome.DECLINED,
        );
        expect(stand.moved('refund')).toBe(2);
      });

      it('is found after a lost answer and never made twice', async ({
        skip,
      }) => {
        const { refunds } = stand.provider;
        if (!refunds) return skip();
        const done = await paid();
        const asked = refund(done, '59.00');
        stand.loseNextAnswer();
        expect(await refunds.start(asked)).toEqual({
          outcome: OnlineOutcome.UNKNOWN,
          transaction: null,
        });
        expect(
          await stand.provider.findOperation(refundRef(asked, done)),
        ).not.toBeNull();
        await refunds.start({ ...asked, isRepeat: true });
        expect(stand.moved('refund')).toBe(1);
      });
    });

    describe('saved card', () => {
      const charge = (savedCardRef: string) => ({
        operationId: randomUUID(),
        savedCardRef,
        amount: money('59.00'),
        currency: stand.sale.currency,
        description: 'Klendo, тариф «Команда», месяц',
        notifyUrl: 'https://api.klendo.test/notify',
        afterDecline: false,
        isRepeat: false,
      });

      it('is charged without the owner', async ({ skip }) => {
        const { savedCards } = stand.provider;
        if (!savedCards) return skip();
        const { savedCardRef } = await paid({ saveCard: true });
        const { outcome, transaction } = await savedCards.charge(
          charge(savedCardRef!),
        );
        expect(outcome).toBe(OnlineOutcome.SUCCEEDED);
        expect(transaction?.amount.toFixed(2)).toBe('59.00');
      });

      it('is unknown while the provider is silent', async ({ skip }) => {
        const { savedCards } = stand.provider;
        if (!savedCards) return skip();
        const { savedCardRef } = await paid({ saveCard: true });
        stand.goSilent();
        expect((await savedCards.charge(charge(savedCardRef!))).outcome).toBe(
          OnlineOutcome.UNKNOWN,
        );
      });

      it('is found after a lost answer and never charged twice', async ({
        skip,
      }) => {
        const { savedCards } = stand.provider;
        if (!savedCards) return skip();
        const { savedCardRef } = await paid({ saveCard: true });
        const asked = charge(savedCardRef!);
        const before = stand.moved('payment');
        stand.loseNextAnswer();
        expect((await savedCards.charge(asked)).outcome).toBe(
          OnlineOutcome.UNKNOWN,
        );
        expect(
          await stand.provider.findOperation(payment(asked.operationId)),
        ).toMatchObject({ outcome: OnlineOutcome.SUCCEEDED });
        await savedCards.charge({ ...asked, isRepeat: true });
        expect(stand.moved('payment')).toBe(before + 1);
      });
    });
  });
}
