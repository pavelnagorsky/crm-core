import { TrafficSource } from '@prisma/client';

/** What a person wants to book, without who they are: the request of a draft. */
export interface VisitRequest {
  serviceIds: string[];
  bundleId: string | null;
  /** Lengths of hourly services. */
  durations: { serviceId: string; minutes: number }[];
  /** The one they asked for, a person or a resource; null: anyone. */
  staffId: string | null;
  /** Who was shown with the time, one per service: on the card - who it is agreed with. */
  preferredStaffIds: string[];
  /** A seat in a class; the service, the master and the time are of the class. */
  sessionId: string | null;
  /** Local time of the location, of a class too; null before a time is chosen. */
  startAt: string | null;
  promoCode: string | null;
  certificateCode: string | null;
  /** «Без абонемента». */
  withoutAbonement: boolean;
  /** «Для кого: Маша». */
  forWhom: string | null;
  /** Typed by a person new to the salon. */
  firstName: string | null;
  source: TrafficSource | null;
}
