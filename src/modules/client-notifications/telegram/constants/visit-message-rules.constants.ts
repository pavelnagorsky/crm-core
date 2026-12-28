import { BookingStatus, SmsMessageKind } from '@prisma/client';
import { BookingMessageKind } from '../enums/booking-message-kind.enum.js';
import { VisitMessageKind } from '../interfaces/visit-message-kind.type.js';
import { VisitMessageRule } from '../interfaces/visit-message-rule.interface.js';

const { PENDING, CONFIRMED, CANCELLED } = BookingStatus;

export const VISIT_MESSAGE_RULES: Readonly<
  Record<VisitMessageKind, VisitMessageRule>
> = {
  [BookingMessageKind.BOOKED]: {
    statuses: [CONFIRMED],
    sms: SmsMessageKind.SELF_BOOKED,
  },
  [BookingMessageKind.REQUESTED]: {
    statuses: [PENDING],
    sms: null,
    isOwnStep: true,
  },
  [BookingMessageKind.MOVED]: {
    statuses: [CONFIRMED],
    sms: SmsMessageKind.SELF_RESCHEDULED,
  },
  [BookingMessageKind.MOVE_REQUESTED]: {
    statuses: [PENDING],
    sms: null,
    isOwnStep: true,
  },
  [BookingMessageKind.CANCELLED]: {
    statuses: [CANCELLED],
    sms: null,
    isOwnStep: true,
  },
  [BookingMessageKind.LINKED]: {
    statuses: [PENDING, CONFIRMED],
    sms: null,
    isOwnStep: true,
  },
  [BookingMessageKind.CONFIRMED]: {
    statuses: [CONFIRMED],
    sms: SmsMessageKind.REQUEST_CONFIRMED,
  },
  [BookingMessageKind.REQUEST_DECLINED]: {
    statuses: [CANCELLED],
    sms: SmsMessageKind.STAFF_CANCELLED,
  },
  [BookingMessageKind.RESTORED]: { statuses: [CONFIRMED], sms: null },
  [BookingMessageKind.STAFF_BOOKED]: {
    statuses: [PENDING, CONFIRMED],
    sms: SmsMessageKind.STAFF_CREATED,
  },
  [BookingMessageKind.STAFF_MOVED]: {
    statuses: [PENDING, CONFIRMED],
    sms: SmsMessageKind.STAFF_RESCHEDULED,
  },
  [BookingMessageKind.STAFF_CANCELLED]: {
    statuses: [CANCELLED],
    sms: SmsMessageKind.STAFF_CANCELLED,
  },
  [BookingMessageKind.REMINDER]: {
    statuses: [PENDING, CONFIRMED],
    sms: SmsMessageKind.REMINDER,
  },
  [BookingMessageKind.SESSION_STAFF_CHANGED]: {
    statuses: [PENDING, CONFIRMED],
    sms: SmsMessageKind.SESSION_STAFF_CHANGED,
  },
  [BookingMessageKind.SESSION_CANCELLED]: {
    statuses: [CANCELLED],
    sms: SmsMessageKind.SESSION_CANCELLED,
  },
  [BookingMessageKind.WAITLIST_ENROLLED]: {
    statuses: [PENDING, CONFIRMED],
    sms: SmsMessageKind.WAITLIST_ENROLLED,
  },
};
