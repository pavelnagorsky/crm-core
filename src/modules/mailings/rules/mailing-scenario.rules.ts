import { MailingScenarioType } from '@prisma/client';
import {
  MAILING_BIRTHDAY_DAYS_DEFAULT,
  MAILING_BIRTHDAY_DAYS_MAX,
  MAILING_BIRTHDAY_DAYS_MIN,
  MAILING_LAPSED_DAYS_DEFAULT,
  MAILING_LAPSED_DAYS_MAX,
  MAILING_LAPSED_DAYS_MIN,
} from '../constants/mailing.constants.js';
import { MAILING_SCENARIO_DEFAULT_TEXTS } from '../constants/mailing-default-texts.js';

/** N of a scenario before the salon set it: null for «Пора повторить». */
export function defaultScenarioDays(type: MailingScenarioType): number | null {
  switch (type) {
    case MailingScenarioType.REPEAT:
      return null;
    case MailingScenarioType.LAPSED:
      return MAILING_LAPSED_DAYS_DEFAULT;
    case MailingScenarioType.BIRTHDAY:
      return MAILING_BIRTHDAY_DAYS_DEFAULT;
  }
}

/** N fits the scenario: none for «Пора повторить», 14..365 for «Давно не был», 0..14 for «День рождения». */
export function scenarioDaysValid(type: MailingScenarioType, days: number | null): boolean {
  switch (type) {
    case MailingScenarioType.REPEAT:
      return days === null;
    case MailingScenarioType.LAPSED:
      return days !== null && days >= MAILING_LAPSED_DAYS_MIN && days <= MAILING_LAPSED_DAYS_MAX;
    case MailingScenarioType.BIRTHDAY:
      return days !== null && days >= MAILING_BIRTHDAY_DAYS_MIN && days <= MAILING_BIRTHDAY_DAYS_MAX;
  }
}

/** The text a scenario stores: null for the default one, so a later better default reaches it. */
export function storedScenarioText(type: MailingScenarioType, text: string | null): string | null {
  const trimmed = text?.trim() ?? '';
  return trimmed === '' || trimmed === MAILING_SCENARIO_DEFAULT_TEXTS[type] ? null : trimmed;
}
