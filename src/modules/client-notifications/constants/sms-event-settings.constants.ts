import { SmsMessageKind } from '@prisma/client';
import { SmsEventSetting } from '../interfaces/sms-event-setting.interface.js';

/** The event rows of the «Клиентам» table, in screen order; the review request, certificate, abonement, bonus and level rows are last. */
export const SMS_EVENT_SETTINGS: readonly SmsEventSetting[] = [
  {
    key: 'selfBooked',
    kind: SmsMessageKind.SELF_BOOKED,
    toggle: 'smsSelfBooked',
    telegram: 'telegramSelfBooked',
    text: 'textSelfBooked',
  },
  {
    key: 'selfRescheduled',
    kind: SmsMessageKind.SELF_RESCHEDULED,
    toggle: 'smsSelfRescheduled',
    telegram: 'telegramSelfRescheduled',
    text: 'textSelfRescheduled',
  },
  {
    key: 'requestConfirmed',
    kind: SmsMessageKind.REQUEST_CONFIRMED,
    toggle: 'smsRequestConfirmed',
    telegram: null,
    text: 'textRequestConfirmed',
  },
  {
    key: 'staffCreated',
    kind: SmsMessageKind.STAFF_CREATED,
    toggle: 'smsStaffCreated',
    telegram: 'telegramStaffCreated',
    text: 'textStaffCreated',
  },
  {
    key: 'staffRescheduled',
    kind: SmsMessageKind.STAFF_RESCHEDULED,
    toggle: 'smsStaffRescheduled',
    telegram: 'telegramStaffRescheduled',
    text: 'textStaffRescheduled',
  },
  {
    key: 'staffCancelled',
    kind: SmsMessageKind.STAFF_CANCELLED,
    toggle: 'smsStaffCancelled',
    telegram: 'telegramStaffCancelled',
    text: 'textStaffCancelled',
  },
  {
    key: 'sessionStaffChanged',
    kind: SmsMessageKind.SESSION_STAFF_CHANGED,
    toggle: 'smsSessionStaffChanged',
    telegram: 'telegramSessionStaffChanged',
    text: 'textSessionStaffChanged',
  },
  {
    key: 'sessionCancelled',
    kind: SmsMessageKind.SESSION_CANCELLED,
    toggle: 'smsSessionCancelled',
    telegram: 'telegramSessionCancelled',
    text: 'textSessionCancelled',
  },
  {
    key: 'waitlistEnrolled',
    kind: SmsMessageKind.WAITLIST_ENROLLED,
    toggle: 'smsWaitlistEnrolled',
    telegram: 'telegramWaitlistEnrolled',
    text: 'textWaitlistEnrolled',
  },
  {
    key: 'seriesEnrolled',
    kind: SmsMessageKind.SERIES_ENROLLED,
    toggle: 'smsSeriesEnrolled',
    telegram: 'telegramSeriesEnrolled',
    text: 'textSeriesEnrolled',
  },
  {
    key: 'seriesChanged',
    kind: SmsMessageKind.SERIES_CHANGED,
    toggle: 'smsSeriesChanged',
    telegram: 'telegramSeriesChanged',
    text: 'textSeriesChanged',
  },
  {
    key: 'seriesEnded',
    kind: SmsMessageKind.SERIES_ENDED,
    toggle: 'smsSeriesEnded',
    telegram: 'telegramSeriesEnded',
    text: 'textSeriesEnded',
  },
  {
    key: 'seriesLeft',
    kind: SmsMessageKind.SERIES_LEFT,
    toggle: 'smsSeriesLeft',
    telegram: 'telegramSeriesLeft',
    text: 'textSeriesLeft',
  },
  {
    key: 'reviewRequest',
    kind: SmsMessageKind.REVIEW_REQUEST,
    toggle: 'smsReviewRequest',
    telegram: null,
    text: 'textReviewRequest',
  },
  {
    key: 'certificateRedeemed',
    kind: SmsMessageKind.CERTIFICATE_REDEEMED,
    toggle: 'smsCertificateRedeemed',
    telegram: null,
    text: 'textCertificateRedeemed',
  },
  {
    key: 'certificateExpiring',
    kind: SmsMessageKind.CERTIFICATE_EXPIRING,
    toggle: 'smsCertificateExpiring',
    telegram: null,
    text: 'textCertificateExpiring',
  },
  {
    key: 'abonementExpiring',
    kind: SmsMessageKind.ABONEMENT_EXPIRING,
    toggle: 'smsAbonementExpiring',
    telegram: null,
    text: 'textAbonementExpiring',
  },
  {
    key: 'bonusEarned',
    kind: SmsMessageKind.BONUS_EARNED,
    toggle: 'smsBonusEarned',
    telegram: null,
    text: 'textBonusEarned',
  },
  {
    key: 'bonusReferral',
    kind: SmsMessageKind.BONUS_REFERRAL,
    toggle: 'smsBonusReferral',
    telegram: null,
    text: 'textBonusReferral',
  },
  {
    key: 'bonusExpiring',
    kind: SmsMessageKind.BONUS_EXPIRING,
    toggle: 'smsBonusExpiring',
    telegram: null,
    text: 'textBonusExpiring',
  },
  {
    key: 'levelUp',
    kind: SmsMessageKind.LEVEL_UP,
    toggle: 'smsLevelUp',
    telegram: null,
    text: 'textLevelUp',
  },
  {
    key: 'levelExpiring',
    kind: SmsMessageKind.LEVEL_EXPIRING,
    toggle: 'smsLevelExpiring',
    telegram: null,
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
