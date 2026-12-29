import { OnlineDeclineReason } from '../../../online/enums/online-decline-reason.enum.js';

type Rule = { reason: OnlineDeclineReason; canRetry: boolean };

const rule = (reason: OnlineDeclineReason, canRetry = false): Rule => ({
  reason,
  canRetry,
});

/**
 * docs.bepaid.by, using_api/processing_codes. bePaid does not say which refusals may be repeated: only those that pass
 * with time are. A code that is not here is a plain refusal without a repeat.
 */
export const BEPAID_DECLINE_CODES: Readonly<Record<string, Rule>> = {
  'F.0114': rule(OnlineDeclineReason.INSUFFICIENT_FUNDS, true),
  'F.0117': rule(OnlineDeclineReason.LIMIT_EXCEEDED, true),
  'F.0119': rule(OnlineDeclineReason.LIMIT_EXCEEDED, true),
  'F.0120': rule(OnlineDeclineReason.TEMPORARY, true),
  'F.0121': rule(OnlineDeclineReason.TEMPORARY, true),
  'F.0124': rule(OnlineDeclineReason.TEMPORARY, true),

  'F.0101': rule(OnlineDeclineReason.CARD_EXPIRED),
  'F.0100': rule(OnlineDeclineReason.CARD_INVALID),
  'F.0111': rule(OnlineDeclineReason.CARD_INVALID),
  'F.0115': rule(OnlineDeclineReason.CARD_INVALID),
  'F.0116': rule(OnlineDeclineReason.CARD_INVALID),
  'F.0126': rule(OnlineDeclineReason.CARD_INVALID),
  'F.0127': rule(OnlineDeclineReason.CARD_INVALID),

  'F.0112': rule(OnlineDeclineReason.AUTHENTICATION_FAILED),
  'F.0129': rule(OnlineDeclineReason.AUTHENTICATION_FAILED),
  'F.0130': rule(OnlineDeclineReason.AUTHENTICATION_FAILED),
  'F.0131': rule(OnlineDeclineReason.AUTHENTICATION_FAILED),
  'F.0132': rule(OnlineDeclineReason.AUTHENTICATION_FAILED),
  'F.0133': rule(OnlineDeclineReason.AUTHENTICATION_FAILED),
  'F.0134': rule(OnlineDeclineReason.AUTHENTICATION_FAILED),
  'F.4035': rule(OnlineDeclineReason.AUTHENTICATION_FAILED),

  'F.0102': rule(OnlineDeclineReason.CONFIGURATION),
  'F.0103': rule(OnlineDeclineReason.CONFIGURATION),
  'F.0104': rule(OnlineDeclineReason.CONFIGURATION),
  'F.0106': rule(OnlineDeclineReason.CONFIGURATION),
  'F.0107': rule(OnlineDeclineReason.CONFIGURATION),
  'F.0113': rule(OnlineDeclineReason.CONFIGURATION),
  'F.0128': rule(OnlineDeclineReason.CONFIGURATION),
  'E.1021': rule(OnlineDeclineReason.CONFIGURATION),
};

/** «Duplicate»: the first one may well have passed, so this is no refusal. */
export const BEPAID_DUPLICATE_CODES: ReadonlySet<string> = new Set([
  'F.0108',
  'F.1002',
  'E.1018',
]);
