import {
  AiAddon,
  AiFeature,
  Prisma,
  SubscriptionEventType,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../../shared/database/transactions/testing/test-database.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { AiAddonMonth } from '../../interfaces/ai-addon-month.interface.js';
import { aiAddon, aiMonth } from '../../testing/ai-addon.fixtures.js';
import { billingSettings } from '../../testing/owner-billing.fixtures.js';
import { minsk, paidSubscription } from '../../testing/payment.fixtures.js';
import { AiAddonService } from './ai-addon.service.js';

const FEATURE = AiFeature.CLIENT_BOOKING;
const NOW = new Date('2027-01-05T14:00:00+03:00');
const admin = BillingActors.admin('admin-1');

function setup({
  addon = null as AiAddon | null,
  months = [] as AiAddonMonth[],
  suspendedAt = null as Date | null,
} = {}) {
  const tx = {
    aiAddon: {
      findUnique: vi.fn().mockResolvedValue(addon),
      upsert: vi.fn(),
    },
    aiAddonPeriod: {
      findMany: vi.fn().mockResolvedValue(months),
      update: vi.fn(),
      create: vi.fn(),
    },
  };
  const subscription = paidSubscription({
    paidUntil: minsk('2030-01-01'),
    accessEndsAt: minsk('2030-01-01'),
    suspendedAt,
  });
  const events = { record: vi.fn() };
  const service = new AiAddonService(
    testDb(tx),
    {
      lock: async () => subscription,
      withLock: async (_: string, run: Function) =>
        inTransaction(tx, () => run(subscription)),
    } as never,
    events as never,
    { read: async () => ({ ...billingSettings(), graceDays: 3 }) } as never,
  );
  return { service, tx, events };
}

describe('AiAddonService', () => {
  describe('startTrial', () => {
    it('14 days to midnight of the business', async () => {
      const { service, tx, events } = setup();
      await service.startTrial('brand-1', FEATURE, 'user-1', NOW);
      expect(tx.aiAddon.upsert.mock.calls[0][0].update).toEqual({
        trialStartedAt: NOW,
        trialEndsAt: minsk('2027-01-19'),
        trialUserId: 'user-1',
      });
      expect(events.record.mock.calls[0][1]).toBe(
        SubscriptionEventType.AI_TRIAL_STARTED,
      );
    });

    it.each([
      [
        'tried before',
        { addon: aiAddon({ trialStartedAt: minsk('2026-12-01') }) },
        ErrorCode.AI_TRIAL_USED,
      ],
      [
        'paid before',
        { months: [aiMonth('2026-11-01', '2026-12-01')] },
        ErrorCode.AI_TRIAL_USED,
      ],
      [
        'switched off by Klendo',
        { addon: aiAddon({ disabledAt: minsk('2026-12-01') }) },
        ErrorCode.AI_OFF,
      ],
      [
        'a suspended business',
        { suspendedAt: minsk('2026-12-01') },
        ErrorCode.AI_OFF,
      ],
    ])('refused: %s', async (_, state, code) => {
      const { service, tx } = setup(state);
      await expect(
        service.startTrial('brand-1', FEATURE, 'user-1', NOW),
      ).rejects.toMatchObject({ errorCode: code.code });
      expect(tx.aiAddon.upsert).not.toHaveBeenCalled();
    });

    it('refused: the person has tried it in another business', async () => {
      const { service, tx } = setup();
      tx.aiAddon.upsert.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('unique', {
          code: 'P2002',
          clientVersion: '7',
          meta: { target: 'AiAddon_trial_user_key' },
        }),
      );
      await expect(
        service.startTrial('brand-1', FEATURE, 'user-1', NOW),
      ).rejects.toMatchObject({ errorCode: ErrorCode.AI_TRIAL_USED.code });
    });
  });

  it('the trial is spent: paid months start today, one by one', async () => {
    const { service, tx } = setup({
      addon: aiAddon({ trialEndsAt: minsk('2027-01-12') }),
      months: [
        aiMonth('2027-01-12', '2027-02-12'),
        aiMonth('2027-02-12', '2027-03-12'),
      ],
    });
    const terms = await inTransaction(tx, () =>
      service.lockTerms('brand-1', FEATURE, NOW),
    );
    await inTransaction(tx, () => service.endTrial(terms!, FEATURE, NOW));
    expect(tx.aiAddon.upsert.mock.calls[0][0].update).toEqual({
      trialEndsAt: NOW,
    });
    expect(
      tx.aiAddonPeriod.update.mock.calls.map(([{ data }]) => data),
    ).toEqual([
      { startsAt: minsk('2027-01-05'), endsAt: minsk('2027-02-05') },
      { startsAt: minsk('2027-02-05'), endsAt: minsk('2027-03-05') },
    ]);
  });

  describe('giveDays', () => {
    const give = (service: AiAddonService) =>
      service.giveDays(
        'brand-1',
        FEATURE,
        { days: 7, reason: 'sorry' },
        admin,
        NOW,
      );

    it.each([
      ['2026-12-10', '2027-01-10', '2027-01-17'],
      // Grace days: from today, not from the end that has passed.
      ['2026-12-03', '2027-01-03', '2027-01-12'],
    ])('a month until %s-%s gets longer', async (startsOn, endsOn, until) => {
      const { service, tx } = setup({ months: [aiMonth(startsOn, endsOn)] });
      await give(service);
      expect(tx.aiAddonPeriod.update).toHaveBeenCalledWith({
        where: { id: `month-${startsOn}` },
        data: { endsAt: minsk(until) },
      });
    });

    it('a trial that goes on gets longer', async () => {
      const { service, tx } = setup({
        addon: aiAddon({ trialEndsAt: minsk('2027-01-12') }),
      });
      await give(service);
      expect(tx.aiAddon.upsert.mock.calls[0][0].update).toEqual({
        trialEndsAt: minsk('2027-01-19'),
      });
    });

    it.each([
      ['nothing was paid', [], 50],
      [
        'the term is over',
        [aiMonth('2026-11-01', '2026-12-01', { dialogs: 500 })],
        500,
      ],
    ])('%s: new days from today', async (_, months, dialogs) => {
      const { service, tx } = setup({ months });
      await give(service);
      expect(tx.aiAddonPeriod.create).toHaveBeenCalledWith({
        data: {
          brandId: 'brand-1',
          feature: FEATURE,
          startsAt: minsk('2027-01-05'),
          endsAt: minsk('2027-01-12'),
          dialogs,
        },
      });
    });
  });
});
