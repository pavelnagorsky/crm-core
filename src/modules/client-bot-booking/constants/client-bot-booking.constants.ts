import { HOUR_MS } from '../../client-bot/constants/client-bot.constants.js';

/** A card of a visit may be confirmed this long. */
export const DRAFT_TTL_MS = HOUR_MS;
/** Bookings of one person through the bots of a business; more is for the booking page. */
export const VISITS_A_DAY = 3;
export const UPCOMING_VISITS = 5;
export const UPCOMING_SESSIONS = 12;
/** Messages of «Мои записи». */
export const SHOWN_VISITS = 10;
/** Times in one message. */
export const SHOWN_TIMES = 6;
/** The same after «Ещё время»; Telegram takes 100 buttons. */
export const ALL_TIMES = 80;
/** Days to choose from under the times. */
export const NEXT_DAYS = 3;
/** «На сколько задержитесь?» */
export const LATE_MINUTES = [10, 20, 30] as const;
/** Answers of the salon to a late client. */
export const LATE_ANSWER_QUEUE = 'client-bot-booking.late-answer';
/** «Салон ждёт вас» is no news after it. */
export const LATE_ANSWER_MS = HOUR_MS;
/** Length of «Для кого» and of a name. */
export const FOR_WHOM_LENGTH = 100;
export const NAME_LENGTH = 60;
