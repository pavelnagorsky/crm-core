import { BookingChannelStatus } from '../enums/booking-channel-status.enum.js';
import { BookingPublishBlocker } from '../enums/booking-publish-blocker.enum.js';
import { BookingChannelPublishService } from './booking-channel-publish.service.js';

function setup(blockers: [string, BookingPublishBlocker | null][], open: string[] = []) {
  const openness = {
    publishBlockers: vi.fn().mockResolvedValue(new Map(blockers)),
    openLocationIds: vi.fn().mockResolvedValue(new Set(open)),
  };
  return new BookingChannelPublishService(openness as never);
}

const { DRAFT, PUBLISHED } = BookingChannelStatus;

describe('BookingChannelPublishService', () => {
  it('publishes a channel of an open location', async () => {
    await expect(setup([['l1', null]]).assertTransition('l1', DRAFT, PUBLISHED)).resolves.toBeUndefined();
  });

  it.each([
    [BookingPublishBlocker.CLOSED, 'BOOKING_CHANNEL_CLOSED'],
    [BookingPublishBlocker.NO_SERVICES, 'BOOKING_CHANNEL_NOT_BOOKABLE'],
    [BookingPublishBlocker.NO_SCHEDULE, 'BOOKING_CHANNEL_NO_SCHEDULE'],
  ])('refuses %s', async (blocker, code) => {
    await expect(
      setup([['l1', blocker]]).assertTransition('l1', DRAFT, PUBLISHED),
    ).rejects.toMatchObject({ errorCode: code, status: 409 });
  });

  it('treats an inactive location as closed', async () => {
    await expect(setup([]).assertTransition('l1', DRAFT, PUBLISHED)).rejects.toMatchObject({
      errorCode: 'BOOKING_CHANNEL_CLOSED',
    });
  });

  it('hides a channel without checks and refuses the same status', async () => {
    await expect(setup([]).assertTransition('l1', PUBLISHED, DRAFT)).resolves.toBeUndefined();
    await expect(setup([]).assertTransition('l1', DRAFT, DRAFT)).rejects.toMatchObject({
      errorCode: 'BOOKING_CHANNEL_STATUS_ALREADY_SET',
    });
  });

  it('publishes a network page while one of its locations is open', async () => {
    await expect(
      setup([], ['l2']).assertNetworkTransition(['l1', 'l2'], DRAFT, PUBLISHED),
    ).resolves.toBeUndefined();
    await expect(
      setup([], []).assertNetworkTransition(['l1', 'l2'], DRAFT, PUBLISHED),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_CHANNEL_NOT_BOOKABLE', status: 409 });
  });
});
