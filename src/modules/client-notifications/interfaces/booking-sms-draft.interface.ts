import { SmsMessageKind, SmsProviderKind } from '@prisma/client';
import { SmsBooking } from './sms-booking.interface.js';
import { SmsLocationProfile } from './sms-location-profile.interface.js';

/** Everything an SMS about a booking is built from. */
export interface BookingSmsDraft {
  booking: SmsBooking;
  kind: SmsMessageKind;
  template: string;
  /** `{link}` value; empty when the template has no link. */
  link: string;
  profile: SmsLocationProfile;
  provider: SmsProviderKind;
  sender: string | null;
  sendAt: Date;
  reminderKey: string | null;
}
