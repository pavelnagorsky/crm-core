import { SmsSelfEventKind } from './sms-self-event-kind.interface.js';
import { SmsStaffNoticeKind } from './sms-staff-notice-kind.interface.js';

/** Events of a booking the client is told about; each has its switches by channel. */
export type BookingEventSmsKind = SmsSelfEventKind | SmsStaffNoticeKind;
