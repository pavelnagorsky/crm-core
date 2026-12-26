import { MessageBooking } from './message-booking.interface.js';

/** A booking as client SMS need it: the current state at the moment of queueing. */
export interface SmsBooking extends MessageBooking {
  id: string;
  createdAt: Date;
  clientFirstName: string;
  clientLastName: string;
  staffNames: string[];
  /** Title of the first service: the only one of a group session participant. */
  serviceTitle: string;
  cancellationReason: string | null;
}
