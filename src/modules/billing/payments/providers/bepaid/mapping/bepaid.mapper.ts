import { MoneyUtils } from '../../../../../../shared/money/money.utils.js';
import { OnlineDeclineReason } from '../../../online/enums/online-decline-reason.enum.js';
import { OnlineOutcome } from '../../../online/enums/online-outcome.enum.js';
import { OnlineTransactionKind } from '../../../online/enums/online-transaction-kind.enum.js';
import { OnlineCard } from '../../../online/interfaces/online-card.interface.js';
import { OnlineDecline } from '../../../online/interfaces/online-decline.interface.js';
import { OnlineTransaction } from '../../../online/interfaces/online-transaction.interface.js';
import {
  BEPAID_DECLINE_CODES,
  BEPAID_THREE_D_SECURE_CODES,
  BEPAID_UNPROVEN_CODES,
} from '../constants/bepaid-decline-codes.js';
import { JsonObject, JsonReader } from './json-reader.js';

const { object, text, integer, date } = JsonReader;

/** An authorization is not here on purpose: it holds money and does not take it, and we never ask for one. */
const KINDS: ReadonlyMap<string | null, OnlineTransactionKind> = new Map([
  ['payment', OnlineTransactionKind.PAYMENT],
  ['refund', OnlineTransactionKind.REFUND],
  ['chargeback', OnlineTransactionKind.CHARGEBACK],
]);

/** Words of bePaid into ours. */
export const BepaidMapper = {
  /** Null when it is not a movement of money we know, or lacks what makes it one. */
  transaction(raw: JsonObject): OnlineTransaction | null {
    const kind = KINDS.get(text(raw.type));
    const uid = text(raw.uid);
    const minor = integer(raw.amount);
    const currency = text(raw.currency);
    // Without the mark of a test we cannot tell real money from play money.
    if (
      !kind ||
      !uid ||
      minor === null ||
      !currency ||
      typeof raw.test !== 'boolean'
    )
      return null;
    const outcome = outcomeOf(raw);
    const card = object(raw.credit_card);
    return {
      uid,
      parentUid: text(raw.parent_uid),
      operationId: text(raw.tracking_id),
      kind,
      outcome,
      amount: MoneyUtils.fromMinor(minor),
      currency: currency.toUpperCase(),
      isTest: raw.test,
      paidAt: date(raw.paid_at),
      card: cardOf(card),
      savedCardRef: text(card.token),
      receiptUrl: ownUrl(text(raw.receipt_url)),
      decline:
        outcome === OnlineOutcome.DECLINED
          ? BepaidMapper.decline(codeOf(raw))
          : null,
    };
  },

  decline(code: string | null): OnlineDecline {
    const known = BEPAID_DECLINE_CODES.get(code ?? '');
    return {
      reason: known?.reason ?? OnlineDeclineReason.DECLINED,
      canRetry: known?.canRetry ?? false,
      code,
    };
  },
};

/** We open it ourselves: only an address of bePaid. */
function ownUrl(value: string | null): string | null {
  if (!value || !URL.canParse(value)) return null;
  const { protocol, hostname } = new URL(value);
  return protocol === 'https:' && hostname.endsWith('.bepaid.by')
    ? value
    : null;
}

function outcomeOf(raw: JsonObject): OnlineOutcome {
  switch (text(raw.status)) {
    case 'successful':
      return OnlineOutcome.SUCCEEDED;
    case 'failed':
      return BEPAID_UNPROVEN_CODES.has(codeOf(raw) ?? '')
        ? OnlineOutcome.UNKNOWN
        : OnlineOutcome.DECLINED;
    case 'incomplete':
      return waitsForCardholder(raw)
        ? OnlineOutcome.ACTION_REQUIRED
        : OnlineOutcome.PENDING;
    case 'pending':
      return OnlineOutcome.PENDING;
    case 'expired':
    case 'deleted':
      return OnlineOutcome.EXPIRED;
    // `error` too: it does not prove that no money moved.
    default:
      return OnlineOutcome.UNKNOWN;
  }
}

/** `redirect_url` says nothing: successful payments have it too. */
function waitsForCardholder(raw: JsonObject): boolean {
  return (
    text(raw.type) === 'payment' &&
    (text(object(raw.three_d_secure_verification).status) === 'incomplete' ||
      BEPAID_THREE_D_SECURE_CODES.has(codeOf(raw) ?? ''))
  );
}

function codeOf(raw: JsonObject): string | null {
  return text(raw.code);
}

function cardOf(card: JsonObject): OnlineCard | null {
  const last4 = text(card.last_4);
  const brand = text(card.brand);
  if (!last4 && !brand) return null;
  return {
    brand,
    last4,
    expiresMonth: integer(card.exp_month),
    expiresYear: integer(card.exp_year),
  };
}
