import { OnlineDeclineReason } from '../../../online/enums/online-decline-reason.enum.js';
import { OnlineDecline } from '../../../online/interfaces/online-decline.interface.js';

type Rule = Pick<OnlineDecline, 'reason' | 'canRetry'>;

const rule = (reason: OnlineDeclineReason, canRetry = false): Rule => ({
  reason,
  canRetry,
});

/**
 * docs.bepaid.by/ru/using_api/processing_codes, read 2026-12-29. bePaid does not say which refusals may be repeated:
 * only those that pass with time are. A code that is not here is a plain refusal without a repeat.
 */
export const BEPAID_DECLINE_CODES: ReadonlyMap<string, Rule> = new Map([
  ['F.0114', rule(OnlineDeclineReason.INSUFFICIENT_FUNDS, true)],
  ['F.0123', rule(OnlineDeclineReason.LIMIT_EXCEEDED, true)],
  ['F.0124', rule(OnlineDeclineReason.LIMIT_EXCEEDED, true)],
  ['F.0125', rule(OnlineDeclineReason.LIMIT_EXCEEDED, true)],
  ['F.0117', rule(OnlineDeclineReason.TEMPORARY, true)],
  ['F.0119', rule(OnlineDeclineReason.DECLINED, true)],
  ['F.0120', rule(OnlineDeclineReason.DECLINED, true)],
  ['F.0121', rule(OnlineDeclineReason.TEMPORARY, true)],
  ['F.0111', rule(OnlineDeclineReason.CARD_EXPIRED)],
  ['F.0100', rule(OnlineDeclineReason.CARD_INVALID)],
  ['F.0101', rule(OnlineDeclineReason.CARD_INVALID)],
  ['F.0115', rule(OnlineDeclineReason.CARD_INVALID)],
  ['F.0116', rule(OnlineDeclineReason.CARD_INVALID)],
  ['F.0126', rule(OnlineDeclineReason.CARD_INVALID)],
  ['F.0127', rule(OnlineDeclineReason.CARD_INVALID)],
  ['F.0112', rule(OnlineDeclineReason.AUTHENTICATION_FAILED)],
  ['F.0129', rule(OnlineDeclineReason.AUTHENTICATION_FAILED)],
  ['F.0130', rule(OnlineDeclineReason.AUTHENTICATION_FAILED)],
  ['F.0131', rule(OnlineDeclineReason.AUTHENTICATION_FAILED)],
  ['F.0132', rule(OnlineDeclineReason.AUTHENTICATION_FAILED)],
  ['F.0133', rule(OnlineDeclineReason.AUTHENTICATION_FAILED)],
  ['F.0134', rule(OnlineDeclineReason.AUTHENTICATION_FAILED)],
  ['F.4035', rule(OnlineDeclineReason.AUTHENTICATION_FAILED)],
  ['F.0102', rule(OnlineDeclineReason.CONFIGURATION)],
  ['F.0103', rule(OnlineDeclineReason.CONFIGURATION)],
  ['F.0104', rule(OnlineDeclineReason.CONFIGURATION)],
  ['F.0106', rule(OnlineDeclineReason.CONFIGURATION)],
  ['F.0107', rule(OnlineDeclineReason.CONFIGURATION)],
  ['F.0113', rule(OnlineDeclineReason.CONFIGURATION)],
  ['F.0128', rule(OnlineDeclineReason.CONFIGURATION)],
  ['E.1021', rule(OnlineDeclineReason.CONFIGURATION)],
]);

/**
 * «Failed» that proves nothing: a duplicate of something that may have passed, an unfinished one before it, no answer or
 * a broken one from the bank. The end is learned later.
 */
export const BEPAID_UNPROVEN_CODES: ReadonlySet<string> = new Set([
  'F.0108',
  'F.0135',
  'F.1000',
  'F.1001',
  'F.1002',
  'F.1003',
  'F.1060',
  'E.1018',
  'E.1035',
  'E.1036',
]);

/** The bank sent the cardholder to confirm. */
export const BEPAID_THREE_D_SECURE_CODES: ReadonlySet<string> = new Set([
  'P.4011',
  'P.4012',
  'F.4011',
  'F.4012',
]);
