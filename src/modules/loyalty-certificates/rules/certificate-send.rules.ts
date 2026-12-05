import { certificateValidUntilOf } from '../../loyalty/rules/certificate-columns.rules.js';
import { HttpStatus } from '@nestjs/common';
import { LoyaltyAccountStatus } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { isPastValidity } from '../../loyalty/rules/certificate-validity.rules.js';

/** At least one of the phone and the email: 400 VALIDATION_ERROR. */
export function assertSendContacts(contacts: {
  phone?: string | null;
  email?: string | null;
}): void {
  if (contacts.phone?.trim() || contacts.email?.trim()) return;
  throw new AppException(ErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, [
    { field: 'phone', error: 'phone or email is required' },
    { field: 'email', error: 'phone or email is required' },
  ]);
}

/**
 * Only an ACTIVE certificate is sent: VOIDED 409 CERTIFICATE_VOIDED, EXPIRED (or past its last
 * day before the job ran) 409 CERTIFICATE_EXPIRED `{ validUntil }`, USED 409
 * CERTIFICATE_NOT_USABLE `{ status }`.
 */
export function assertSendable(
  account: Pick<LoyaltyAccountWithLocations, 'status' | 'validUntil'>,
  today: string,
): void {
  if (account.status === LoyaltyAccountStatus.VOIDED)
    throw new AppException(ErrorCode.CERTIFICATE_VOIDED, HttpStatus.CONFLICT);
  if (
    account.status === LoyaltyAccountStatus.EXPIRED ||
    isPastValidity(account.validUntil, today)
  )
    throw new AppException(ErrorCode.CERTIFICATE_EXPIRED, HttpStatus.CONFLICT, {
      validUntil: TimeUtils.dateOnlyStr(certificateValidUntilOf(account)),
    });
  if (account.status !== LoyaltyAccountStatus.ACTIVE)
    throw new AppException(
      ErrorCode.CERTIFICATE_NOT_USABLE,
      HttpStatus.CONFLICT,
      {
        status: account.status,
      },
    );
}
