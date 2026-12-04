import { StaffNotificationKind } from '@prisma/client';

/** Kinds about a booking with the same data. */
export type StaffNotificationBookingKind =
  | typeof StaffNotificationKind.BOOKING_CREATED
  | typeof StaffNotificationKind.BOOKING_REQUESTED
  | typeof StaffNotificationKind.BOOKING_CHANGED
  | typeof StaffNotificationKind.BOOKING_CANCELLED
  | typeof StaffNotificationKind.BOOKING_UNASSIGNED
  | typeof StaffNotificationKind.BOOKING_CONFIRMED_BY_CLIENT;
