import { ClientAiSource } from '../interfaces/client-ai-source.interface.js';

const TRIAL_DAY = 15;
const PAID_DAY_MIN = 30;
const PAID_DAY_SHARE = 1 / 5;
const PERIOD_SHARE = 1 / 2;

/** Dialogues people without a phone may use together: fake accounts never spend all a business has paid for. */
export function guestCaps({
  isTrial,
  limit,
}: Pick<ClientAiSource, 'isTrial' | 'limit'>): { day: number; period: number } {
  return {
    day: isTrial
      ? TRIAL_DAY
      : Math.max(PAID_DAY_MIN, Math.floor(limit * PAID_DAY_SHARE)),
    period: Math.floor(limit * PERIOD_SHARE),
  };
}
