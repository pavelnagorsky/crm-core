import { defineDomainEvent } from '../../domain-events/define-domain-event.js';
import type { BonusAdjustmentKind } from '../enums/bonus-adjustment-kind.enum.js';
import type { LevelChangeReason } from '../enums/level-change-reason.enum.js';

/**
 * Facts of the bonus program (docs/loyalty-stage2-api.md, section 16), published in the transaction
 * of the change. Subject: `BONUS_PROGRAM` for the program, `LOYALTY_ACCOUNT` (the bonus account) for
 * the rest; brand of the program. Money and days are strings (`15.00`, `YYYY-MM-DD`), bonuses are
 * whole numbers. The accrual of each purchase (EARN) is a projection of visits and sales and has no
 * event of its own.
 */

/**
 * The program was saved. Its subscriber recounts levels: `notifyLevelUp` - thresholds or levels
 * changed on a program that stays on (a switch-on raises levels silently).
 */
export const BonusProgramUpdated = defineDomainEvent<{
  enabledChanged: boolean;
  levelsChanged: boolean;
  notifyLevelUp: boolean;
}>('loyalty.bonus-program-updated');

/** The first plus of a purchase (EARN or WELCOME); never published twice for one purchase. */
export const BonusesEarned = defineDomainEvent<{
  accountId: string;
  purchaseId: string;
  amount: number;
  balance: number;
}>('loyalty.bonuses-earned');

/** A REFERRAL line: the referrer got the reward for the first visit of the new client. */
export const ReferralRewarded = defineDomainEvent<{
  accountId: string;
  referredClientId: string;
  amount: number;
  balance: number;
}>('loyalty.referral-rewarded');

/** Granted or deducted by hand; `amount` is what was taken in fact for a deduction. */
export const BonusesAdjusted = defineDomainEvent<{
  accountId: string;
  kind: BonusAdjustmentKind;
  amount: number;
  balance: number;
  notify: boolean;
}>('loyalty.bonuses-adjusted');

/** The level of a client changed; `null` level ids are the first level. */
export const LevelChanged = defineDomainEvent<{
  accountId: string;
  fromLevelId: string | null;
  toLevelId: string | null;
  reason: LevelChangeReason;
  notify: boolean;
}>('loyalty.level-changed');

/** 12:00 of the brand, 14 days before the bonuses burn, once per burn day (`expiringNoticeFor`). */
export const BonusesExpiring = defineDomainEvent<{
  accountId: string;
  balance: number;
  burnOn: string;
}>('loyalty.bonuses-expiring');

/** 12:00 of the brand, 14 days before the review, once per review day (`levelNoticeFor`). */
export const LevelExpiring = defineDomainEvent<{
  accountId: string;
  levelId: string;
  reviewOn: string;
  keepRemaining: string;
}>('loyalty.level-expiring');

/** No visits for `expiryDays`: the whole balance burnt. Actor SYSTEM. */
export const BonusesExpired = defineDomainEvent<{
  accountId: string;
  amount: number;
}>('loyalty.bonuses-expired');
