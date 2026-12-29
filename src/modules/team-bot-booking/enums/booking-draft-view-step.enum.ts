import { TeamBookingDraftStep } from '@prisma/client';

/** What the bot draws: a step, or the end. */
export const BookingDraftViewStep = {
  ...TeamBookingDraftStep,
  DONE: 'DONE',
} as const;

export type BookingDraftViewStep =
  (typeof BookingDraftViewStep)[keyof typeof BookingDraftViewStep];
