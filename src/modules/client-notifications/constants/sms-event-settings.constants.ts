import { SmsMessageKind } from '@prisma/client';
import { SmsEventSetting } from '../interfaces/sms-event-setting.interface.js';

/** The event rows of the «Клиентам» table, in screen order; the review request, certificate, abonement, bonus and level rows are last. */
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
    key: 'sessionStaffChanged',
    kind: SmsMessageKind.SESSION_STAFF_CHANGED,
    toggle: 'smsSessionStaffChanged',
    text: 'textSessionStaffChanged',
  },
  {
    key: 'sessionCancelled',
    kind: SmsMessageKind.SESSION_CANCELLED,
    toggle: 'smsSessionCancelled',
    text: 'textSessionCancelled',
  },
  {
    key: 'waitlistEnrolled',
    kind: SmsMessageKind.WAITLIST_ENROLLED,
    toggle: 'smsWaitlistEnrolled',
    text: 'textWaitlistEnrolled',
  },
  {
    key: 'seriesEnrolled',
    kind: SmsMessageKind.SERIES_ENROLLED,
    toggle: 'smsSeriesEnrolled',
    text: 'textSeriesEnrolled',
  },
  {
    key: 'seriesChanged',
    kind: SmsMessageKind.SERIES_CHANGED,
    toggle: 'smsSeriesChanged',
    text: 'textSeriesChanged',
  },
  {
    key: 'seriesEnded',
    kind: SmsMessageKind.SERIES_ENDED,
    toggle: 'smsSeriesEnded',
    text: 'textSeriesEnded',
  },
  {
    key: 'seriesLeft',
    kind: SmsMessageKind.SERIES_LEFT,
    toggle: 'smsSeriesLeft',
    text: 'textSeriesLeft',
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
  {
    key: 'bonusEarned',
    kind: SmsMessageKind.BONUS_EARNED,
    toggle: 'smsBonusEarned',
    text: 'textBonusEarned',
  },
  {
    key: 'bonusReferral',
    kind: SmsMessageKind.BONUS_REFERRAL,
    toggle: 'smsBonusReferral',
    text: 'textBonusReferral',
  },
  {
    key: 'bonusExpiring',
    kind: SmsMessageKind.BONUS_EXPIRING,
    toggle: 'smsBonusExpiring',
    text: 'textBonusExpiring',
  },
  {
    key: 'levelUp',
    kind: SmsMessageKind.LEVEL_UP,
    toggle: 'smsLevelUp',
    text: 'textLevelUp',
  },
  {
    key: 'levelExpiring',
    kind: SmsMessageKind.LEVEL_EXPIRING,
    toggle: 'smsLevelExpiring',
    text: 'textLevelExpiring',
  },
];

/** The link SMS is sent by hand: it has no switch, only a text. */
export const CERTIFICATE_LINK_TEXT_FIELD = 'textCertificateLink' as const;

export function smsEventSetting(kind: SmsMessageKind): SmsEventSetting {
  const setting = SMS_EVENT_SETTINGS.find((item) => item.kind === kind);
  if (!setting) throw new Error(`No settings row for SMS kind ${kind}`);
  return setting;
}
