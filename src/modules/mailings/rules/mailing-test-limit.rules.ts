import { MAILING_TEST_LIMIT, MAILING_TEST_WINDOW_HOURS } from '../constants/mailing.constants.js';

const HOUR_MS = 3_600_000;

/** Test messages are counted from this moment. */
export function testWindowStart(now: Date): Date {
  return new Date(now.getTime() - MAILING_TEST_WINDOW_HOURS * HOUR_MS);
}

/** The brand sent all its test messages for the last 24 hours. */
export function testLimitReached(sentInWindow: number): boolean {
  return sentInWindow >= MAILING_TEST_LIMIT;
}
