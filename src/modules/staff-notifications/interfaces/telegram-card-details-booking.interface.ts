import { StaffKind } from '@prisma/client';
import { StaffBookingCardAction } from './staff-booking-card-action.type.js';

/** The booking of a card as it is now. */
export interface TelegramCardDetailsBooking {
  id: string;
  version: number;
  client: string;
  service: string;
  day: string;
  time: string;
  endTime: string;
  staff: { id: string; name: string; kind: StaffKind } | null;
  moveTo: { id: string; name: string }[];
  actions: StaffBookingCardAction[];
}
