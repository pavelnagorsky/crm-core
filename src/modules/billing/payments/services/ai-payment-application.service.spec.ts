import {
  AiAddonPaymentKind,
  BillingPeriod,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { AiAddonMonth } from '../../interfaces/ai-addon-month.interface.js';
import { AiPaymentTerms } from '../../interfaces/ai-payment-terms.interface.js';
import { AI_PACKS, aiMonth, aiTerms } from '../../testing/ai-addon.fixtures.js';
import { minsk, pendingPayment } from '../../testing/payment.fixtures.js';
import { AiPaymentApplicationService } from './ai-payment-application.service.js';

const NOW = new Date('2027-01-20T10:00:00+03:00');
const admin = BillingActors.admin('admin-1');

function setup(months: AiAddonMonth[] = []) {
  const terms = aiTerms({ months });
  const tx = {
    aiAddonPeriod: { createMany: vi.fn(), updateMany: vi.fn() },
    subscriptionPayment: { update: vi.fn() },
  };
  const requests = { closePaidOtherwise: vi.fn() };
  const publish = vi.fn();
  const persist = vi.fn(async (period: object) =>
    pendingPayment({
      ...period,
      purpose: SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
    }),
  );
  const service = new AiPaymentApplicationService(
    { termsOf: async () => terms } as never,
    { findAll: async () => AI_PACKS } as never,
    requests as never,
    { record: vi.fn() } as never,
    { publish } as never,
  );
  const apply = (bought: Partial<AiPaymentTerms>) =>
    service.apply(
      terms.subscription,
      {
        terms: {
          kind: AiAddonPaymentKind.PERIOD,
          dialogs: 500,
          billingPeriod: BillingPeriod.MONTH,
          monthIds: [],
          paidAt: NOW,
          ...bought,
        },
        persist,
      },
      admin,
      tx as never,
      NOW,
    );
  return { apply, tx, requests, publish, persist };
}

describe('AiPaymentApplicationService', () => {
  it('a year: twelve months, only the request for the AI is closed', async () => {
    const { apply, tx, requests, publish, persist } = setup();
    await apply({ billingPeriod: BillingPeriod.YEAR });
    expect(persist).toHaveBeenCalledWith({
      periodStart: minsk('2027-01-20'),
      periodEnd: minsk('2028-01-20'),
    });
    const [{ data }] = tx.aiAddonPeriod.createMany.mock.calls[0];
    expect(data).toHaveLength(12);
    expect(data[1]).toMatchObject({
      startsAt: minsk('2027-02-20'),
      dialogs: 500,
      paymentId: 'pay-1',
    });
    // A started month of a year costs as much as a month does.
    expect(data[1].monthlyPrice.toFixed(2)).toBe('69.00');
    expect(requests.closePaidOtherwise.mock.calls[0][1]).toBe(
      SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
    );
    expect(publish.mock.calls[0][2].data.purpose).toBe(
      SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
    );
  });

  describe('a bigger pack', () => {
    const paid = [
      aiMonth('2027-01-10', '2027-02-10'),
      aiMonth('2027-02-10', '2027-03-10'),
    ];
    const upgrade = {
      kind: AiAddonPaymentKind.UPGRADE,
      billingPeriod: null,
      monthIds: paid.map(({ id }) => id),
    };

    it('the paid months get it, nothing is added', async () => {
      const { apply, tx, persist } = setup(paid);
      await apply(upgrade);
      expect(persist).toHaveBeenCalledWith({
        periodStart: minsk('2027-01-10'),
        periodEnd: minsk('2027-03-10'),
      });
      expect(tx.aiAddonPeriod.updateMany).toHaveBeenCalledWith({
        where: { id: { in: upgrade.monthIds } },
        data: { dialogs: 500 },
      });
      expect(tx.aiAddonPeriod.createMany).not.toHaveBeenCalled();
      const [{ data }] = tx.subscriptionPayment.update.mock.calls[0];
      expect(data.upgradedFrom).toEqual(
        paid.map(({ id }) => ({ id, dialogs: 150, amount: '14.50' })),
      );
    });

    it('a month that ended while the money was on its way gets it too', async () => {
      const ended = aiMonth('2026-12-10', '2027-01-10');
      const { apply, tx } = setup([ended]);
      await apply({
        ...upgrade,
        monthIds: [ended.id],
        paidAt: minsk('2027-01-09'),
      });
      expect(tx.aiAddonPeriod.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: { dialogs: 500 } }),
      );
    });

    it.each([
      ['one of them is over', [aiMonth('2026-12-10', '2027-01-10'), paid[1]]],
      ['it has the pack already', [{ ...paid[0], dialogs: 500 }, paid[1]]],
      ['none is left', []],
    ])('refused when %s', async (_, months) => {
      const { apply, persist } = setup(months);
      await expect(
        apply({
          ...upgrade,
          monthIds: months.length ? months.map(({ id }) => id) : ['gone'],
        }),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.AI_UPGRADE_OUTDATED.code,
      });
      expect(persist).not.toHaveBeenCalled();
    });
  });
});
