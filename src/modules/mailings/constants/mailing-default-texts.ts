import { MailingScenarioType } from '@prisma/client';

/** Texts a scenario sends while the salon has not changed them (docs/mailings-api.md, section 4). */
export const MAILING_SCENARIO_DEFAULT_TEXTS: Readonly<Record<MailingScenarioType, string>> = {
  [MailingScenarioType.REPEAT]: '{clientName}, пора повторить «{service}». Записаться: {link}',
  [MailingScenarioType.LAPSED]: '{clientName}, давно вас не видели. Будем рады снова: {link}',
  [MailingScenarioType.BIRTHDAY]: '{clientName}, {salon} поздравляет с днём рождения! Записаться: {link}',
};

/** The start of a one-off mailing text the salon writes on. */
export const MAILING_CAMPAIGN_DEFAULT_TEXT = '{clientName}, {salon}: ';

/** Scenarios in the order a client in several of them on one day gets them (docs/mailings-plan.md, section 4). */
export const MAILING_SCENARIO_ORDER: readonly MailingScenarioType[] = [
  MailingScenarioType.BIRTHDAY,
  MailingScenarioType.REPEAT,
  MailingScenarioType.LAPSED,
];
