import {
  BookingStatus,
  EmailMessage,
  EmailStatus,
  SmsMessage,
  SmsMessageStatus,
} from '@prisma/client';
import { ClientNotificationsFacade } from '../../../client-notifications/client-notifications.facade.js';
import { LocationService } from '../../../location/services/location.service.js';
import { NotificationsService } from '../../../notifications/services/notifications.service.js';
import { ReviewsFacade } from '../../../reviews/reviews.facade.js';
import { BookingReviewRequestDto } from '../../dto/booking-review-request.dto.js';
import { booking } from '../../testing/factories/booking.factory.js';
import { BookingReviewRequestReadService } from './booking-review-request-read.service.js';

const END = new Date('2026-12-01T11:00:00.000Z');
const NOW = new Date('2026-12-02T12:00:00.000Z');

function setup({ reviewsEnabled = true, reviewed = false } = {}) {
  const email = {
    status: EmailStatus.SENT,
    sentAt: new Date('2026-12-01T13:05:00.000Z'),
    queuedAt: new Date('2026-12-01T13:00:00.000Z'),
  } as EmailMessage;
  const sms = {
    status: SmsMessageStatus.QUEUED,
    sentAt: null,
    sendAt: new Date('2026-12-02T06:00:00.000Z'),
  } as SmsMessage;
  const locations = {
    getBookingSettings: vi.fn().mockResolvedValue({ reviewsEnabled }),
  };
  const reviews = {
    findReviewedBookingIds: vi
      .fn()
      .mockResolvedValue(new Set(reviewed ? ['booking-1'] : [])),
  };
  const notifications = {
    latestReviewRequest: vi.fn().mockResolvedValue(email),
  };
  const clientNotifications = {
    latestReviewRequestSms: vi.fn().mockResolvedValue(sms),
  };
  const service = new BookingReviewRequestReadService(
    locations as unknown as LocationService,
    reviews as unknown as ReviewsFacade,
    notifications as unknown as NotificationsService,
    clientNotifications as unknown as ClientNotificationsFacade,
  );
  return { service, notifications, clientNotifications };
}

const completed = () =>
  booking({ status: BookingStatus.COMPLETED, endAt: END });

describe('BookingReviewRequestReadService', () => {
  it('returns the link expiry and the newest email and SMS', async () => {
    const { service, notifications, clientNotifications } = setup();
    const state = await service.find(completed(), NOW);
    expect(notifications.latestReviewRequest).toHaveBeenCalledWith(
      'booking-1',
    );
    expect(clientNotifications.latestReviewRequestSms).toHaveBeenCalledWith(
      'booking-1',
    );
    expect(BookingReviewRequestDto.fromState(state!)).toEqual({
      linkExpiresAt: '2026-12-15T11:00:00.000Z',
      email: { status: EmailStatus.SENT, at: '2026-12-01T13:05:00.000Z' },
      sms: { status: SmsMessageStatus.QUEUED, at: '2026-12-02T06:00:00.000Z' },
    });
  });

  it('null when reviews are off, a review exists, the visit is not completed, deleted or the link expired', async () => {
    expect(
      await setup({ reviewsEnabled: false }).service.find(completed(), NOW),
    ).toBeNull();
    expect(
      await setup({ reviewed: true }).service.find(completed(), NOW),
    ).toBeNull();
    const { service, notifications } = setup();
    expect(
      await service.find(
        booking({ status: BookingStatus.CONFIRMED, endAt: END }),
        NOW,
      ),
    ).toBeNull();
    expect(
      await service.find(
        { ...completed(), deletedAt: new Date('2026-12-02T00:00:00.000Z') },
        NOW,
      ),
    ).toBeNull();
    expect(
      await service.find(completed(), new Date('2026-12-15T11:00:00.000Z')),
    ).toBeNull();
    expect(notifications.latestReviewRequest).not.toHaveBeenCalled();
  });
});
