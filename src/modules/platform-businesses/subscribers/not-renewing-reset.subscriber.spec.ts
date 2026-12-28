import { SubscriptionPaymentPurpose } from '@prisma/client';
import { expectOrderIndependent } from '../../domain-events/testing/expect-order-independent.js';
import { PlatformBusinessProfilesService } from '../services/platform-business-profiles.service.js';
import { NotRenewingResetSubscriber } from './not-renewing-reset.subscriber.js';

const at = (hour: number) => new Date(Date.UTC(2026, 11, 27, hour));

function setup(markedAt: Date) {
  const mark: { at: Date | null } = { at: markedAt };
  const profiles = {
    clearNotRenewingBefore: (_brandId: string, moment: Date) => {
      if (mark.at && mark.at < moment) mark.at = null;
      return Promise.resolve();
    },
  };
  const subscriber = new NotRenewingResetSubscriber(
    profiles as unknown as PlatformBusinessProfilesService,
  );
  return { mark, subscriber };
}

type Message = Parameters<NotRenewingResetSubscriber['onPaymentReceived']>[0];

const event = (hour: number, purpose?: SubscriptionPaymentPurpose) =>
  ({
    brandId: 'brand',
    occurredAt: at(hour).toISOString(),
    data: { purpose },
  }) as unknown as Message;

const deliver = (subscriber: NotRenewingResetSubscriber, message: Message) =>
  message.data.purpose
    ? subscriber.onPaymentReceived(message)
    : subscriber.onTrialExtended(message);

describe('NotRenewingResetSubscriber', () => {
  it.each([
    ['older than the last event', at(10), null],
    ['set after every event', at(20), at(20)],
  ])('ends the same in any order, a mark %s', async (_name, marked, left) => {
    const { mark, subscriber } = setup(marked);
    await expectOrderIndependent({
      events: [
        event(9, SubscriptionPaymentPurpose.PLAN),
        event(12),
        event(14, SubscriptionPaymentPurpose.PLAN),
      ],
      arrange: () => {
        mark.at = marked;
        return Promise.resolve();
      },
      deliver: (message) => deliver(subscriber, message),
      read: () => Promise.resolve(mark.at),
    });
    expect(mark.at).toEqual(left);
  });

  it('keeps the mark when only the AI was paid for', async () => {
    const { mark, subscriber } = setup(at(10));
    await deliver(
      subscriber,
      event(12, SubscriptionPaymentPurpose.AI_CLIENT_BOOKING),
    );
    expect(mark.at).toEqual(at(10));
  });
});
