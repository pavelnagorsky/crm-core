import { SubscriptionNoticeKind } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { ACTIVE_BRAND_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { SYSTEM_ACTOR } from '../../../domain-events/constants/system-actor.js';
import { SubscriptionNoticeDue as SubscriptionNoticeDueEvent } from '../../events/billing.events.js';
import {
  minsk,
  subscriptionClients,
  SubscriptionClientMock,
} from '../../testing/subscription.fixtures.js';
import { SubscriptionNoticeService } from './subscription-notice.service.js';

describe('SubscriptionNoticeService', () => {
  let db: SubscriptionClientMock;
  let tx: SubscriptionClientMock;
  const publisher = { publish: vi.fn() };
  let service: SubscriptionNoticeService;

  beforeEach(() => {
    vi.clearAllMocks();
    ({ db, tx } = subscriptionClients());
    service = new SubscriptionNoticeService(testDb(db), publisher as never);
  });

  it('candidates exclude deleted and suspended brands', async () => {
    db.subscription.findMany.mockResolvedValue([]);
    const from = minsk('2026-11-01');
    const to = minsk('2026-12-01');
    await service.findCandidates(from, to);
    expect(db.subscription.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          suspendedAt: null,
          accessEndsAt: { gte: from, lte: to },
          brand: ACTIVE_BRAND_WHERE,
        },
      }),
    );
  });

  it('record is true only for the first insert and publishes once', async () => {
    const due = {
      kind: SubscriptionNoticeKind.TRIAL_ENDING,
      anchorAt: minsk('2026-12-01'),
      daysBefore: 3,
    };
    const subscription = { id: 'sub-1', brandId: 'brand-1' };
    tx.subscriptionNotice.createMany.mockResolvedValueOnce({ count: 1 });
    tx.subscriptionNotice.createMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.record(subscription, due)).resolves.toBe(true);
    await expect(service.record(subscription, due)).resolves.toBe(false);
    expect(tx.subscriptionNotice.createMany).toHaveBeenCalledWith({
      data: [{ subscriptionId: 'sub-1', ...due }],
      skipDuplicates: true,
    });
    expect(publisher.publish).toHaveBeenCalledTimes(1);
    expect(publisher.publish).toHaveBeenCalledWith(SubscriptionNoticeDueEvent, {
      brandId: 'brand-1',
      actor: SYSTEM_ACTOR,
      subject: { type: 'SUBSCRIPTION', id: 'sub-1' },
      data: {
        subscriptionId: 'sub-1',
        kind: SubscriptionNoticeKind.TRIAL_ENDING,
        endsAt: due.anchorAt.toISOString(),
        daysBefore: due.daysBefore,
      },
    });
  });
});
