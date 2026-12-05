import { SmsMessageKind } from '@prisma/client';
import { SmsEventSetting } from '../interfaces/sms-event-setting.interface.js';

/** The event rows of the «Клиентам» table, in screen order; the review request, certificate and abonement rows are last. */
export const SMS_EVENT_SETTINGS: readonly SmsEventSetting[] = [
  {
    key: 'selfBooked',
    kind: SmsMessageKind.SELF_BOOKED,
    toggle: 'smsSelfBooked',
    text: 'textSelfBooked',
  },
  {
    key: 'selfRescheduled',
    kind: SmsMessageKind.SELF_RESCHEDULED,
    toggle: 'smsSelfRescheduled',
    text: 'textSelfRescheduled',
  },
  {
    key: 'requestConfirmed',
    kind: SmsMessageKind.REQUEST_CONFIRMED,
    toggle: 'smsRequestConfirmed',
    text: 'textRequestConfirmed',
  },
  {
    key: 'staffCreated',
    kind: SmsMessageKind.STAFF_CREATED,
    toggle: 'smsStaffCreated',
    text: 'textStaffCreated',
  },
  {
    key: 'staffRescheduled',
    kind: SmsMessageKind.STAFF_RESCHEDULED,
    toggle: 'smsStaffRescheduled',
    text: 'textStaffRescheduled',
  },
  {
    key: 'staffCancelled',
    kind: SmsMessageKind.STAFF_CANCELLED,
    toggle: 'smsStaffCancelled',
    text: 'textStaffCancelled',
  },
  {
    key: 'reviewRequest',
    kind: SmsMessageKind.REVIEW_REQUEST,
    toggle: 'smsReviewRequest',
    text: 'textReviewRequest',
  },
  {
    key: 'certificateRedeemed',
    kind: SmsMessageKind.CERTIFICATE_REDEEMED,
    toggle: 'smsCertificateRedeemed',
    text: 'textCertificateRedeemed',
  },
  {
    key: 'certificateExpiring',
    kind: SmsMessageKind.CERTIFICATE_EXPIRING,
    toggle: 'smsCertificateExpiring',
    text: 'textCertificateExpiring',
  },
  {
    key: 'abonementExpiring',
    kind: SmsMessageKind.ABONEMENT_EXPIRING,
    toggle: 'smsAbonementExpiring',
    text: 'textAbonementExpiring',
  },
];

/** The link SMS is sent by hand: it has no switch, only a text. */
export const CERTIFICATE_LINK_TEXT_FIELD = 'textCertificateLink' as const;

export function smsEventSetting(kind: SmsMessageKind): SmsEventSetting {
  const setting = SMS_EVENT_SETTINGS.find((item) => item.kind === kind);
  if (!setting) throw new Error(`No settings row for SMS kind ${kind}`);
  return setting;
}
