import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { OnlineDeclineReason } from '../enums/online-decline-reason.enum.js';
import { OnlineOutcome } from '../enums/online-outcome.enum.js';
import { OnlineTransactionKind } from '../enums/online-transaction-kind.enum.js';
import { PaymentPageState } from '../enums/payment-page-state.enum.js';
import { OnlineTransaction } from '../interfaces/online-transaction.interface.js';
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

    const paid = async (
      over: Partial<OpenPageCommand> = {},
    ): Promise<OnlineTransaction> => {
      const page = await stand.provider.openPage(command(over));
      stand.pay(page, 'good');
      const { transactions } = await stand.provider.fetchPage(page.ref);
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
        expect(await stand.provider.fetchPage(page.ref)).toEqual({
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
          const again = await stand.provider.findOperation(operationId);
          expect(again?.amount.toFixed(2)).toBe(amount);
        },
      );

      it('names a refusal in our words', async () => {
        const page = await stand.provider.openPage(command());
        stand.pay(page, 'empty');
        const { transactions } = await stand.provider.fetchPage(page.ref);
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
        expect(await stand.provider.fetchPage(page.ref)).toEqual({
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
        expect((await stand.provider.fetchPage(page.ref)).state).toBe(
          PaymentPageState.UNKNOWN,
        );
        await expect(
          stand.provider.findOperation(randomUUID()),
        ).rejects.toThrow();
        await expect(stand.provider.findTransaction('any')).rejects.toThrow();
      });

      it('differs from an operation nobody has heard of', async () => {
        expect(await stand.provider.findOperation(randomUUID())).toBeNull();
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
      const refund = (payment: OnlineTransaction, amount: string) => ({
        operationId: randomUUID(),
        paymentUid: payment.uid,
        amount: money(amount),
        currency: payment.currency,
        reason: 'По заявлению клиента',
      });

      it('returns the money and points to the payment', async () => {
        const { refunds } = stand.provider;
        if (!refunds) return;
        const payment = await paid();
        const asked = refund(payment, '59.00');
        const { outcome } = await refunds.start(asked);
        expect([OnlineOutcome.SUCCEEDED, OnlineOutcome.PENDING]).toContain(
          outcome,
        );
        stand.settle();
        const done = await stand.provider.findOperation(asked.operationId);
        expect(done).toMatchObject({
          kind: OnlineTransactionKind.REFUND,
          outcome: OnlineOutcome.SUCCEEDED,
          parentUid: payment.uid,
          operationId: asked.operationId,
        });
        expect(done?.uid).not.toBe(payment.uid);
      });

      it('returns a payment in parts, never above it', async () => {
        const { refunds } = stand.provider;
        if (!refunds?.partial) return;
        const payment = await paid();
        for (const part of ['20.00', '39.00']) {
          const { outcome } = await refunds.start(refund(payment, part));
          expect(outcome).not.toBe(OnlineOutcome.DECLINED);
          stand.settle();
        }
        expect((await refunds.start(refund(payment, '0.01'))).outcome).toBe(
          OnlineOutcome.DECLINED,
        );
        expect(stand.moved('refund')).toBe(2);
      });

      it('is found after a lost answer and never made twice', async () => {
        const { refunds } = stand.provider;
        if (!refunds) return;
        const asked = refund(await paid(), '59.00');
        stand.loseNextAnswer();
        expect(await refunds.start(asked)).toEqual({
          outcome: OnlineOutcome.UNKNOWN,
          transaction: null,
        });
        expect(
          await stand.provider.findOperation(asked.operationId),
        ).not.toBeNull();
        await refunds.start(asked);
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
        isRetry: false,
      });

      it('is charged without the owner', async () => {
        const { savedCards } = stand.provider;
        if (!savedCards) return;
        const { savedCardRef } = await paid({ saveCard: true });
        const { outcome, transaction } = await savedCards.charge(
          charge(savedCardRef!),
        );
        expect(outcome).toBe(OnlineOutcome.SUCCEEDED);
        expect(transaction?.amount.toFixed(2)).toBe('59.00');
      });

      it('is found after a lost answer and never charged twice', async () => {
        const { savedCards } = stand.provider;
        if (!savedCards) return;
        const { savedCardRef } = await paid({ saveCard: true });
        const asked = charge(savedCardRef!);
        const before = stand.moved('payment');
        stand.loseNextAnswer();
        expect((await savedCards.charge(asked)).outcome).toBe(
          OnlineOutcome.UNKNOWN,
        );
        expect(
          await stand.provider.findOperation(asked.operationId),
        ).toMatchObject({ outcome: OnlineOutcome.SUCCEEDED });
        await savedCards.charge(asked);
        expect(stand.moved('payment')).toBe(before + 1);
      });
    });
  });
}
