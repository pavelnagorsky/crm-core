import { SmsTextVariable } from '../constants/sms-text.constants.js';

/**
 * Values substituted into an SMS text. A text about a booking has no certificate values and
 * the other way round: the variables a kind may use are checked when its text is saved.
 */
export type SmsTextValues = Partial<Record<SmsTextVariable, string>>;
