import { SmsTextKind } from '../constants/sms-default-texts.js';
import { ClientNotificationsFormRow } from './client-notifications-form-row.interface.js';

/** Where an event row of the settings table keeps its switch and text. */
export interface SmsEventSetting {
  key:
    | 'selfBooked'
    | 'selfRescheduled'
    | 'requestConfirmed'
    | 'staffCreated'
    | 'staffRescheduled'
    | 'staffCancelled'
    | 'sessionStaffChanged'
    | 'sessionCancelled'
    | 'waitlistEnrolled'
    | 'seriesEnrolled'
    | 'seriesChanged'
    | 'seriesEnded'
    | 'seriesLeft'
    | 'reviewRequest'
    | 'certificateRedeemed'
    | 'certificateExpiring'
    | 'abonementExpiring'
    | 'bonusEarned'
    | 'bonusReferral'
    | 'bonusExpiring'
    | 'levelUp'
    | 'levelExpiring';
  kind: SmsTextKind;
  toggle: keyof ClientNotificationsFormRow & `sms${string}`;
  /** The switch of the bot of the salon; null - the bot does not tell this, or tells it always. */
  telegram: (keyof ClientNotificationsFormRow & `telegram${string}`) | null;
  text: keyof ClientNotificationsFormRow & `text${string}`;
}
