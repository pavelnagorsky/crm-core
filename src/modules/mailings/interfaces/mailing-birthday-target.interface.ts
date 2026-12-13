/** A pass day and the birthday it greets: the month-days of birth that fall on it. */
export interface MailingBirthdayTarget {
  /** The pass day the message goes on, YYYY-MM-DD. */
  day: string;
  /** Birthdays greeted on that day as MMDD (`Client.birthMonthDay`); 229 joins 228 in a non-leap year. */
  monthDays: number[];
  /** The year of the birthday: the occasion key. */
  year: number;
}
