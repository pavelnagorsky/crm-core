import { SmsTextVariable } from '../constants/sms-text.constants.js';

/** Values substituted into an SMS text. */
export type SmsTextValues = Record<SmsTextVariable, string>;
