import { AiFeature, SubscriptionEventType } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { SubscriptionTrialExtended } from '../../events/billing.events.js';
import {
  minsk,
  recordedEvents,
  subscription,
  SubscriptionClientMock,
  subscriptionClients,
} from '../../testing/subscription.fixtures.js';
import { SubscriptionEventService } from './subscription-event.service.js';
import { SubscriptionTermsService } from './subscription-terms.service.js';
import { SubscriptionService } from './subscription.service.js';

describe('SubscriptionTermsService', () => {
  const actor = BillingActors.admin('admin-1');
  const cache = { invalidate: vi.fn() };
  let tx: SubscriptionClientMock;
  let service: SubscriptionTermsService;
  let db: SubscriptionClientMock;
  const publisher = { publish: vi.fn() };

  const events = () => recordedEvents(tx);

  beforeEach(() => {
    vi.clearAllMocks();
    ({ db, tx } = subscriptionClients());
    tx.$queryRaw.mockResolvedValue([{ id: 'sub-1' }]);
    service = new SubscriptionTermsService(
      testDb(db),
      new SubscriptionService(testDb(db), cache as never),
      new SubscriptionEventService(testDb(db)),
      publisher as never,
    );
  });

  describe('extendTrials', () => {
    const NOW_ENDS = minsk('2026-12-01');
    const given = (row = subscription({ trialEndsAt: NOW_ENDS })) => {
      db.subscription.findMany.mockResolvedValue([row]);
      tx.subscription.findUnique.mockResolvedValue(row);
    };
    const extend = (until: string, dryRun = false) =>
      service.extendTrials(until, 'сбой', dryRun, actor);

    it('moves the trials that end before and tells about each', async () => {
      given();
      expect(await extend('2026-12-15')).toBe(1);
      expect(tx.subscription.update.mock.calls[0][0].data).toMatchObject({
        trialEndsAt: minsk('2026-12-15'),
      });
      expect(publisher.publish).toHaveBeenCalledWith(
        SubscriptionTrialExtended,
        expect.objectContaining({
          brandId: 'brand-1',
          data: {
            subscriptionId: 'sub-1',
            trialEndsAt: minsk('2026-12-15').toISOString(),
          },
        }),
      );
    });

    it('only counts in a dry run, and leaves the ones that end later', async () => {
      given();
      expect(await extend('2026-12-15', true)).toBe(1);
      expect(await extend('2026-11-15')).toBe(0);
      expect(tx.subscription.update).not.toHaveBeenCalled();
    });

    it('a business that paid while the job was running stays', async () => {
      given();
      tx.subscription.findUnique.mockResolvedValue(
        subscription({ paidUntil: minsk('2027-01-01') }),
      );
      expect(await extend('2026-12-15')).toBe(0);
    });
  });

  describe('setAiLimit', () => {
    it.each([5_000, 0, null])(
      'writes %s and leaves the plan alone',
      async (to) => {
        tx.subscription.findUnique.mockResolvedValue(
          subscription({ aiMonthlyRequests: 50 }),
        );
        await service.setAiLimit(
          'brand-1',
          AiFeature.TEAM_ASSISTANT,
          { monthlyLimit: to, reason: 'договор 7' },
          actor,
        );
        expect(tx.subscription.update.mock.calls[0][0].data).toEqual({
          aiMonthlyRequests: to,
        });
        expect(events()[0]).toMatchObject({
          type: SubscriptionEventType.AI_LIMIT_CHANGED,
          payload: {
            feature: AiFeature.TEAM_ASSISTANT,
            from: 50,
            to,
            reason: 'договор 7',
          },
        });
        expect(cache.invalidate).toHaveBeenCalledTimes(1);
      },
    );
  });

  describe('suspension', () => {
    it('suspend is idempotent', async () => {
      tx.subscription.findUnique.mockResolvedValue(
        subscription({
          suspendedAt: minsk('2026-11-10'),
          suspendReason: 'fraud',
        }),
      );
      await service.suspend('brand-1', 'again', actor);
      expect(tx.subscription.update).not.toHaveBeenCalled();
      expect(tx.subscriptionEvent.create).not.toHaveBeenCalled();
    });

    it('resume clears the suspension and records it', async () => {
      tx.subscription.findUnique.mockResolvedValue(
        subscription({
          suspendedAt: minsk('2026-11-10'),
          suspendReason: 'fraud',
        }),
      );
      await service.resume('brand-1', actor);
      expect(tx.subscription.update.mock.calls[0][0].data).toEqual({
        suspendedAt: null,
        suspendReason: null,
      });
      expect(events()[0]).toMatchObject({
        type: SubscriptionEventType.RESUMED,
        payload: { reason: 'fraud' },
      });
    });
  });
});
