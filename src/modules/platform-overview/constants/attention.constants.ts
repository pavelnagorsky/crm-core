import { PlatformAttentionReason as Reason } from '@prisma/client';

/** From the most urgent: the first reason of a business is its line, the others are its caption. */
export const TODAY_REASONS: readonly Reason[] = [
  Reason.MONEY_UNRESOLVED,
  Reason.REFUND_DECLINED,
  Reason.CHARGE_UNKNOWN,
  Reason.PAYMENT_REQUESTED,
  Reason.PAYMENT_WAITING,
  Reason.PAYMENT_OVERDUE,
  Reason.NETWORK_REQUESTED,
  Reason.REQUEST_NEW,
  Reason.REQUEST_WAITING,
  Reason.FOLLOW_UP,
  Reason.ACCESS_ENDING,
  Reason.ACCESS_ENDED,
];
export const WATCH_REASONS: readonly Reason[] = [
  Reason.NO_BUSINESS,
  Reason.NOT_LAUNCHED,
  Reason.NO_BOOKINGS,
  Reason.QUIET,
  Reason.NEEDS_NETWORK,
  Reason.OVER_LIMIT,
];

/** These can be done or closed, not put off. */
export const URGENT_REASONS: ReadonlySet<Reason> = new Set([
  Reason.MONEY_UNRESOLVED,
  Reason.PAYMENT_REQUESTED,
  Reason.NETWORK_REQUESTED,
  Reason.REQUEST_NEW,
  Reason.REQUEST_WAITING,
]);

/** What is left of a business marked «Не продлевает»: money, requests and what the administrator promised. */
export const NOT_RENEWING_REASONS: ReadonlySet<Reason> = new Set([
  Reason.MONEY_UNRESOLVED,
  Reason.REFUND_DECLINED,
  Reason.CHARGE_UNKNOWN,
  Reason.PAYMENT_REQUESTED,
  Reason.PAYMENT_WAITING,
  Reason.PAYMENT_OVERDUE,
  Reason.REQUEST_NEW,
  Reason.REQUEST_WAITING,
  Reason.FOLLOW_UP,
]);

/** The transfer is still on its way before that. */
export const PAYMENT_WAITING_AFTER_DAYS = 3;
/** Days before the end of access: a trial and a month, a year and «Сеть». */
export const ACCESS_ENDING_DAYS = 7;
export const LONG_ACCESS_ENDING_DAYS = 30;
export const NO_BUSINESS_AFTER_DAYS = 1;
export const NOT_LAUNCHED_AFTER_DAYS = 3;
export const NO_BOOKINGS_AFTER_DAYS = 7;
/** Newcomers older than this are left alone. */
export const NEWCOMER_DAYS = 21;
export const NEEDS_NETWORK_DAYS = 14;
