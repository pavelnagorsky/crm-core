import { certificateValidUntilOf } from './certificate-columns.rules.js';
import { HttpStatus } from '@nestjs/common';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { CertificateUnusableReason } from '../enums/certificate-unusable-reason.enum.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { RedeemIneligibility } from '../interfaces/redeem-ineligibility.interface.js';
import { CertificateRedeemCheck } from '../interfaces/certificate-redeem-check.interface.js';
import { LoyaltyAccountWithLocations } from '../interfaces/loyalty-account-with-locations.interface.js';
import { RedeemCheck } from '../interfaces/redeem-check.interface.js';
import {
  certificateEntryDate,
  certificateToday,
  isPastValidity,
} from './certificate-validity.rules.js';
import { soldAccount } from './loyalty-sale.rules.js';

/** The certificate may be spent at the location: all locations or one of its snapshot. */
export function isValidAtLocation(
  account: Pick<LoyaltyAccountWithLocations, 'allLocations' | 'locations'>,
  locationId: string,
): boolean {
  return (
    account.allLocations ||
    account.locations.some((location) => location.locationId === locationId)
  );
}

/**
 * Checks of one certificate in a payment, in the contract order (docs/loyalty-stage1-api.md,
 * «Проверки каждого сертификата»). The scope check needs the order and stays with the caller.
 * Null when the certificate may pay `check.amount`.
 */
export function certificateRedeemIneligibility(
  account: LoyaltyAccountWithLocations | null,
  check: CertificateRedeemCheck,
): RedeemIneligibility | null {
  if (
    !account ||
    account.type !== LoyaltyAccountType.CERTIFICATE ||
    account.brandId !== check.brandId
  )
    return {
      error: ErrorCode.CERTIFICATE_NOT_FOUND,
      status: HttpStatus.NOT_FOUND,
      responseValue: account ? { accountId: account.id } : {},
    };
  const accountId = account.id;
  if (account.status === LoyaltyAccountStatus.VOIDED)
    return {
      error: ErrorCode.CERTIFICATE_VOIDED,
      status: HttpStatus.CONFLICT,
      responseValue: { accountId },
    };
  if (
    account.status === LoyaltyAccountStatus.EXPIRED ||
    isPastValidity(account.validUntil, check.payDay)
  )
    return {
      error: ErrorCode.CERTIFICATE_EXPIRED,
      status: HttpStatus.CONFLICT,
      responseValue: {
        accountId,
        validUntil: TimeUtils.dateOnlyStr(certificateValidUntilOf(account)),
      },
    };
  if (!isValidAtLocation(account, check.locationId))
    return {
      error: ErrorCode.CERTIFICATE_WRONG_LOCATION,
      status: HttpStatus.CONFLICT,
      responseValue: { accountId },
    };
  if (check.amount.gt(account.balance))
    return {
      error: ErrorCode.CERTIFICATE_BALANCE_EXCEEDED,
      status: HttpStatus.CONFLICT,
      responseValue: { accountId, balance: MoneyUtils.format(account.balance) },
    };
  return null;
}

/**
 * Why a found certificate cannot pay at the location today ("YYYY-MM-DD" in its zone), for the
 * lookup; null when it can. WRONG_SCOPE depends on the order and is the caller's.
 */
export function certificateUnusableReason(
  account: LoyaltyAccountWithLocations,
  locationId: string,
  today: string,
): CertificateUnusableReason | null {
  if (account.status === LoyaltyAccountStatus.VOIDED)
    return CertificateUnusableReason.VOIDED;
  if (
    account.status === LoyaltyAccountStatus.EXPIRED ||
    isPastValidity(account.validUntil, today)
  )
    return CertificateUnusableReason.EXPIRED;
  if (account.status === LoyaltyAccountStatus.USED || account.balance.lte(0))
    return CertificateUnusableReason.USED;
  if (!isValidAtLocation(account, locationId))
    return CertificateUnusableReason.WRONG_LOCATION;
  return null;
}

/**
 * `certificateRedeemIneligibility` of a payment at `check.occurredAt`: the day is the payment day
 * in the certificate zone, or the sale day when the payment is dated before the sale (its REDEEM
 * is dated at the sale, see `certificateEntryDate`).
 */
export function certificatePaymentIneligibility(
  account: LoyaltyAccountWithLocations | null,
  check: RedeemCheck,
): RedeemIneligibility | null {
  const payDay =
    account?.type === LoyaltyAccountType.CERTIFICATE
      ? certificateRedeemDay(soldAccount(account), check.occurredAt)
      : '';
  return certificateRedeemIneligibility(account, {
    brandId: check.brandId,
    locationId: check.locationId,
    payDay,
    amount: check.amount,
  });
}

/** Day "YYYY-MM-DD" of a payment with the certificate, in its zone (see `certificatePaymentIneligibility`). */
export function certificateRedeemDay(
  account: { timezone: string; issuedAt: Date },
  occurredAt: Date,
): string {
  return certificateToday(certificateEntryDate(account, occurredAt), account.timezone);
}
