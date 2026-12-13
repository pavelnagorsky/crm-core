import { MailingScenarioType, SmsMessageKind } from '@prisma/client';
import { SmsMailingKind } from '../../client-notifications/interfaces/sms-mailing-kind.interface.js';

/** The SMS kind of each scenario's messages. */
export const MAILING_SCENARIO_SMS_KIND: Readonly<Record<MailingScenarioType, SmsMailingKind>> = {
  [MailingScenarioType.REPEAT]: SmsMessageKind.MAILING_REPEAT,
  [MailingScenarioType.LAPSED]: SmsMessageKind.MAILING_LAPSED,
  [MailingScenarioType.BIRTHDAY]: SmsMessageKind.MAILING_BIRTHDAY,
};
