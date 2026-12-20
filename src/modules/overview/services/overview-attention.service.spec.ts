import { OverviewAttentionService } from './overview-attention.service.js';
import { AttentionKind } from '../enums/attention-kind.enum.js';

function setup() {
  const bookings = {
    pendingRequests: vi.fn().mockResolvedValue({ count: 3, overdueCount: 1 }),
  };
  const sms = {
    health: vi.fn().mockResolvedValue({
      status: 'ACTIVE',
      lowBalance: true,
      serviceFailed: true,
    }),
  };
  const reviews = {
    unanswered: vi.fn().mockResolvedValue({
      count: 2,
      latest: { rating: 2, excerpt: 'Плохое обслуживание' },
    }),
  };
  const inventory = {
    lowStock: vi.fn().mockResolvedValue({
      count: 4,
      first: { name: 'Шампунь', quantity: '2.000', unit: 'PCS' },
    }),
  };
  const staff = {
    endingSchedules: vi.fn().mockResolvedValue(1),
  };
  const loyalty = {
    expiringCounts: vi
      .fn()
      .mockResolvedValue({ certificates: 2, abonements: 1 }),
  };
  const billing = {
    endingNotice: vi
      .fn()
      .mockResolvedValue({ endsAt: new Date('2026-12-15T00:00:00Z') }),
  };
  const locations = {
    findById: vi.fn().mockResolvedValue({
      brandId: 'brand-1',
      timezone: 'Europe/Minsk',
    }),
  };
  const groupSessions = {
    attention: vi.fn().mockResolvedValue({
      count: 2,
      first: {
        sessionId: 'session-1',
        serviceTitle: 'Хатха-йога',
        staffName: 'Анна Соколова',
        startAt: new Date('2027-03-11T16:00:00Z'),
        problem: 'BUSY',
      },
    }),
  };
  const service = new OverviewAttentionService(
    bookings as never,
    sms as never,
    reviews as never,
    inventory as never,
    staff as never,
    loyalty as never,
    billing as never,
    locations as never,
    groupSessions as never,
  );
  return {
    service,
    bookings,
    sms,
    reviews,
    inventory,
    staff,
    loyalty,
    billing,
    locations,
    groupSessions,
  };
}

const now = new Date('2026-12-08T09:00:00Z');

describe('OverviewAttentionService', () => {
  it('returns non-empty items in urgency order, with scope-specific details', async () => {
    const { service, bookings, staff, loyalty, billing } = setup();

    const items = await service.attention(
      'location-1',
      {
        booking: true,
        groupSession: true,
        locationSettings: true,
        review: true,
        inventory: true,
        staff: true,
        loyalty: true,
        billing: true,
      },
      now,
    );

    expect(items.map((item) => item.kind)).toEqual([
      AttentionKind.REQUESTS_PENDING,
      AttentionKind.GROUP_SESSION_STAFF,
      AttentionKind.SMS_SERVICE_FAILED,
      AttentionKind.SMS_BALANCE_LOW,
      AttentionKind.REVIEWS_UNANSWERED,
      AttentionKind.LOW_STOCK,
      AttentionKind.SCHEDULE_ENDING,
      AttentionKind.LOYALTY_EXPIRING,
      AttentionKind.SUBSCRIPTION_ENDING,
    ]);
    expect(items[0]).toMatchObject({ count: 3, overdueCount: 1 });
    expect(items[1]).toEqual({
      kind: AttentionKind.GROUP_SESSION_STAFF,
      count: 2,
      groupSessionId: 'session-1',
      title: 'Хатха-йога',
      staffName: 'Анна Соколова',
      startAt: '2027-03-11T16:00:00.000Z',
      staffProblem: 'BUSY',
    });
    expect(items[4]).toMatchObject({
      count: 2,
      rating: 2,
      excerpt: 'Плохое обслуживание',
    });
    expect(items[5]).toMatchObject({
      count: 4,
      title: 'Шампунь',
      quantity: '2.000',
      unit: 'PCS',
    });
    expect(items[7]).toMatchObject({
      count: 3,
      certificates: 2,
      abonements: 1,
    });
    expect(items[8]?.endsAt).toBe('2026-12-15T00:00:00.000Z');
    expect(bookings.pendingRequests).toHaveBeenCalledWith(
      'location-1',
      new Date('2026-12-07T21:00:00.000Z'),
      now,
    );
    expect(staff.endingSchedules).toHaveBeenCalledWith(
      'location-1',
      '2026-12-08',
      7,
    );
    expect(loyalty.expiringCounts).toHaveBeenCalledWith('brand-1', now);
    expect(billing.endingNotice).toHaveBeenCalledWith('brand-1', now);
  });

  it('skips domains outside the caller permission scope', async () => {
    const {
      service,
      bookings,
      sms,
      reviews,
      inventory,
      staff,
      loyalty,
      billing,
      groupSessions,
    } = setup();
    const items = await service.attention(
      'location-1',
      {
        booking: false,
        groupSession: false,
        locationSettings: false,
        review: false,
        inventory: false,
        staff: false,
        loyalty: false,
        billing: false,
      },
      now,
    );

    expect(items).toEqual([]);
    expect(bookings.pendingRequests).not.toHaveBeenCalled();
    expect(groupSessions.attention).not.toHaveBeenCalled();
    expect(sms.health).not.toHaveBeenCalled();
    expect(reviews.unanswered).not.toHaveBeenCalled();
    expect(inventory.lowStock).not.toHaveBeenCalled();
    expect(staff.endingSchedules).not.toHaveBeenCalled();
    expect(loyalty.expiringCounts).not.toHaveBeenCalled();
    expect(billing.endingNotice).not.toHaveBeenCalled();
  });
});
