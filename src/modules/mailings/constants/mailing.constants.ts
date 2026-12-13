/** Numbers of the mailings module (docs/mailings-plan.md, sections 3-6 and 13; docs/mailings-api.md). */

/** Scenario messages go out at this hour of the sending location. */
export const MAILING_SEND_HOUR = 11;
export const MAILING_SEND_TIME = '11:00';
/** A missed pass catches up occasions this many days back, not further. */
export const MAILING_CATCH_UP_DAYS = 3;

/** One client gets a mailing message at most once in this many days (brand setting). */
export const MAILING_FREQUENCY_DEFAULT = 3;
export const MAILING_FREQUENCY_MIN = 1;
export const MAILING_FREQUENCY_MAX = 30;

/** «Давно не был»: N days after the client was due. */
export const MAILING_LAPSED_DAYS_DEFAULT = 60;
export const MAILING_LAPSED_DAYS_MIN = 14;
export const MAILING_LAPSED_DAYS_MAX = 365;

/** «День рождения»: N days before the birthday. */
export const MAILING_BIRTHDAY_DAYS_DEFAULT = 3;
export const MAILING_BIRTHDAY_DAYS_MIN = 0;
export const MAILING_BIRTHDAY_DAYS_MAX = 14;

/** «Напомнить о повторе» of a service. */
export const MAILING_INTERVAL_MIN = 1;
export const MAILING_INTERVAL_MAX = 365;
/** Services in one «Задать выбранным» request. */
export const MAILING_INTERVAL_ITEMS_MAX = 500;

/** A booking created this many days after a message counts for it. */
export const MAILING_ATTRIBUTION_DAYS = 14;
/** Scenario stats and the «skipped» counts of warnings cover this many days. */
export const MAILING_STATS_DAYS = 30;
/** A mailing link opens the chosen service, staff and promotion for this many days. */
export const MAILING_LINK_TTL_DAYS = 60;
/** The booking page offers «Не получать рассылки» when a one-off mailing went out this many days ago. */
export const MAILING_AVAILABLE_CAMPAIGN_DAYS = 90;

/** Clients of one one-off mailing transaction. */
export const MAILING_CAMPAIGN_BATCH = 500;
/** A batch writes a few thousand rows: its transaction may run this long. */
export const MAILING_CAMPAIGN_BATCH_TIMEOUT_MS = 120_000;
/** A SENDING mailing untouched this long lost its sender: the cron sends it on. */
export const MAILING_CAMPAIGN_STALE_MINUTES = 5;
/** A scheduled mailing goes out from 10 minutes to 30 days ahead, from 9:00 to 21:00. */
export const MAILING_SCHEDULE_MIN_MINUTES = 10;
export const MAILING_SCHEDULE_MAX_DAYS = 30;
export const MAILING_SCHEDULE_FROM_HOUR = 9;
export const MAILING_SCHEDULE_TO_HOUR = 21;

/** «Отправить себе»: test messages of a brand in 24 hours. */
export const MAILING_TEST_LIMIT = 10;
export const MAILING_TEST_WINDOW_HOURS = 24;

/** Loyalty filters of a one-off mailing. */
export const MAILING_BONUSES_EXPIRING_DAYS = 30;
export const MAILING_ABONEMENT_ENDING_DAYS = 14;
export const MAILING_ABONEMENT_ENDING_VISITS = 1;

/** Sends and links are kept as long as the SMS log; passes only for the catch-up. */
export const MAILING_RETENTION_MONTHS = 12;
export const MAILING_PASS_RETENTION_DAYS = 30;

/** Advisory lock of one client while a mailing message is decided (CLAUDE.md, lock order). */
export const MAILING_CLIENT_LOCK = 'mailing-client';

/** UTM of a mailing link. */
export const MAILING_UTM_SOURCE = 'klendo';
export const MAILING_UTM_MEDIUM = 'sms';

/** Advisory lock of the mailing settings and scenarios of a brand while one is saved. */
export const MAILING_SETTINGS_LOCK = 'mailing-settings';
