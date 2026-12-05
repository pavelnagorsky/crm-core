import { LocationClientNotifications } from '@prisma/client';
import { SmsTextKind } from '../constants/sms-default-texts.js';

/** Where an event row of the settings table keeps its switch and text. */
export interface SmsEventSetting {
  key:
    | 'selfBooked'
    | 'selfRescheduled'
    | 'requestConfirmed'
    | 'staffCreated'
    | 'staffRescheduled'
    | 'staffCancelled'
    | 'reviewRequest'
    | 'certificateRedeemed'
    | 'certificateExpiring'
    | 'abonementExpiring';
  kind: SmsTextKind;
  toggle: keyof LocationClientNotifications & `sms${string}`;
  text: keyof LocationClientNotifications & `text${string}`;
}
