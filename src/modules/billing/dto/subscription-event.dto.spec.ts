import {
  BillingActorRole,
  SubscriptionEvent,
  SubscriptionEventType,
} from '@prisma/client';
import { AdminSubscriptionEventDto } from './admin-subscription-event.dto.js';
import { SubscriptionEventDto } from './subscription-event.dto.js';

const event = {
  id: 'event-1',
  type: SubscriptionEventType.AI_LIMIT_CHANGED,
  actorRole: BillingActorRole.ADMIN,
  payload: { from: null, to: 3000, reason: 'Agreed by phone', adminNote: 'x' },
  createdAt: new Date('2026-12-21T11:02:00Z'),
} as unknown as SubscriptionEvent;

describe('SubscriptionEventDto', () => {
  it('does not give the owner the reason and the note of the admin', () => {
    expect(SubscriptionEventDto.fromEntity(event).payload).toEqual({
      from: null,
      to: 3000,
    });
  });

  it('keeps both for the admin', () => {
    expect(AdminSubscriptionEventDto.fromEntity(event).payload).toMatchObject({
      reason: 'Agreed by phone',
      adminNote: 'x',
    });
  });
});
