import { SubscriptionEventType } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { RecordingPublisher } from '../../../domain-events/testing/recording-publisher.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { SubscriptionCustomPlanRequested } from '../../events/billing.events.js';
import {
  minsk,
  recordedEvents,
  subscription,
  SubscriptionClientMock,
  subscriptionClients,
} from '../../testing/subscription.fixtures.js';
import { SubscriptionCustomPlanService } from './subscription-custom-plan.service.js';
import { SubscriptionEventService } from './subscription-event.service.js';
import { SubscriptionService } from './subscription.service.js';

describe('SubscriptionCustomPlanService', () => {
  const now = minsk('2026-11-25');
  const owner = BillingActors.owner('owner-1');
  let tx: SubscriptionClientMock;
  let events: RecordingPublisher;
  let cache: { invalidate: ReturnType<typeof vi.fn> };
  let service: SubscriptionCustomPlanService;

  function given(row: ReturnType<typeof subscription> | null): void {
    tx.$queryRaw.mockResolvedValue(row ? [{ id: row.id }] : []);
    tx.subscription.findUnique.mockResolvedValue(row);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    const clients = subscriptionClients();
    tx = clients.tx;
    events = new RecordingPublisher();
    cache = { invalidate: vi.fn().mockResolvedValue(undefined) };
    service = new SubscriptionCustomPlanService(
      new SubscriptionService(testDb(clients.db), cache as never),
      new SubscriptionEventService(testDb(clients.db)),
      events.publisher,
      testDb(),
    );
  });

  it('opens the request with the comment, records it and tells the platform', async () => {
    given(subscription());

    const opened = await service.request('brand-1', '12 мастеров', owner, now);

    expect(opened).toBe(true);
    expect(tx.subscription.update).toHaveBeenCalledWith({
      where: { id: 'sub-1' },
      data: {
        customPlanRequestedAt: now,
        customPlanRequestComment: '12 мастеров',
      },
    });
    expect(recordedEvents(tx)).toEqual([
      expect.objectContaining({
        type: SubscriptionEventType.CUSTOM_PLAN_REQUESTED,
        payload: { comment: '12 мастеров' },
      }),
    ]);
    const event = events.expectPublished(SubscriptionCustomPlanRequested, {
      subscriptionId: 'sub-1',
      comment: '12 мастеров',
    });
    expect(event.tx).toBe(tx);
    expect(event.input.brandId).toBe('brand-1');
    expect(cache.invalidate).toHaveBeenCalled();
  });

  it('a repeat while the request is open changes nothing and sends nothing', async () => {
    given(
      subscription({
        customPlanRequestedAt: minsk('2026-11-20'),
        customPlanRequestComment: 'first',
      }),
    );

    const opened = await service.request('brand-1', 'second', owner, now);

    expect(opened).toBe(false);
    expect(tx.subscription.update).not.toHaveBeenCalled();
    expect(recordedEvents(tx)).toEqual([]);
    expect(events.published).toEqual([]);
  });

  it('is allowed on a CUSTOM plan: a brand on «Сеть» may need more seats', async () => {
    given(
      subscription({
        planId: 'network',
        paidUntil: minsk('2027-01-01'),
        accessEndsAt: minsk('2027-01-01'),
      }),
    );

    await expect(service.request('brand-1', null, owner, now)).resolves.toBe(
      true,
    );
    expect(recordedEvents(tx)[0].payload).toEqual({});
  });

  it('a brand without a subscription gets SUBSCRIPTION_NOT_STARTED', async () => {
    given(null);

    await expect(
      service.request('brand-1', null, owner, now),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.SUBSCRIPTION_NOT_STARTED.code,
    });
    expect(events.published).toEqual([]);
  });

  it('the platform closes the request with a reason; what was asked stays in the history', async () => {
    const admin = BillingActors.admin('admin-1');
    given(
      subscription({
        customPlanRequestedAt: now,
        customPlanRequestComment: '12 мастеров',
      }),
    );
    expect(await service.close('brand-1', 'передумали', admin)).toBe(true);
    expect(tx.subscription.update.mock.calls[0][0].data).toEqual({
      customPlanRequestedAt: null,
      customPlanRequestComment: null,
    });
    expect(recordedEvents(tx)).toEqual([
      expect.objectContaining({
        type: SubscriptionEventType.CUSTOM_PLAN_CLOSED,
        payload: {
          requestedAt: now.toISOString(),
          comment: '12 мастеров',
          reason: 'передумали',
        },
      }),
    ]);

    given(subscription());
    expect(await service.close('brand-1', 'передумали', admin)).toBe(false);
    expect(tx.subscription.update).toHaveBeenCalledTimes(1);
  });
});
