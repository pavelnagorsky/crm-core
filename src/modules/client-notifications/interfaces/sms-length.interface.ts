import { SmsEncoding } from '../enums/sms-encoding.enum.js';

export interface SmsLength {
  encoding: SmsEncoding;
  /** Characters as the service counts them: GSM-7 septets or UTF-16 units. */
  length: number;
  segments: number;
}
