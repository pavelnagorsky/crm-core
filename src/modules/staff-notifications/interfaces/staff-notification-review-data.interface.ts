import { StaffNotificationKind } from '@prisma/client';

/** A new review; the visit fields are null for a review without a booking. */
export interface StaffNotificationReviewData {
  kind: typeof StaffNotificationKind.REVIEW_CREATED;
  rating: number;
  clientName: string | null;
  serviceTitle: string | null;
  staffName: string | null;
  startAt: string | null;
  endAt: string | null;
}
