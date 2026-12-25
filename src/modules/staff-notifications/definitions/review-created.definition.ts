import { shortClientName } from '../../clients/rules/client-short-name.rules.js';
import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { StaffBookingEvent } from '../../notifications/enums/staff-booking-event.enum.js';
import { ReviewCreated } from '../../reviews/events/review.events.js';
import { staffBookingEmail } from '../emails/staff-booking.email.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { StaffNoticeReviewSource } from '../interfaces/staff-notice-review-source.interface.js';
import {
  bookingLink,
  staffUserIds,
  visitFields,
} from '../rules/staff-notification-data.rules.js';
import { defineStaffNotification } from './define-staff-notification.js';

/**
 * A client left a review: its masters (or the masters of its booking) and everyone following the
 * location. Imported reviews are not news.
 */
export const reviewCreated = defineStaffNotification({
  name: 'review-created',
  on: [ReviewCreated],
  kind: StaffNotificationKind.REVIEW_CREATED,
  topic: StaffNotificationTopic.REVIEW,
  byClient: true,
  source: async (event, reader): Promise<StaffNoticeReviewSource | null> => {
    const review = await reader.review(event.data.reviewId);
    if (!review || review.imported) return null;
    const booking = review.bookingId
      ? await reader.booking(review.bookingId)
      : null;
    const ownUserIds = review.staffIds.length
      ? await reader.staffUserIds(review.locationId, review.staffIds)
      : staffUserIds(booking?.items ?? []);
    return {
      locationId: review.locationId,
      bookingId: review.bookingId,
      reviewId: review.id,
      review,
      booking,
      ownUserIds,
    };
  },
  audience: { own: (source) => source.ownUserIds, toAll: true },
  data: ({ review, booking }) => {
    const visit = booking ? visitFields(booking) : null;
    return {
      kind: StaffNotificationKind.REVIEW_CREATED,
      rating: review.rating,
      clientName: shortClientName(
        review.authorFirstName,
        review.authorLastName,
      ),
      serviceTitle: visit?.serviceTitle ?? null,
      staffName: visit?.staffName ?? null,
      startAt: visit?.startAt ?? null,
      endAt: visit?.endAt ?? null,
    };
  },
  link: ({ review }) =>
    review.bookingId
      ? bookingLink(review.locationId, review.bookingId)
      : {
          type: StaffNotificationLinkType.REVIEWS,
          locationId: review.locationId,
        },
  email: staffBookingEmail(StaffBookingEvent.REVIEW),
});
