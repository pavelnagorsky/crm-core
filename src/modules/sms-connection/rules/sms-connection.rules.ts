import { HttpStatus } from '@nestjs/common';
import { SmsConnection } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { SmsErrorCode } from '../../../shared/sms/enums/sms-error-code.enum.js';
import { SmsSender } from '../../../shared/sms/interfaces/sms-sender.interface.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { SmsConnectionInput } from '../interfaces/sms-connection-input.interface.js';

/** The stored secret may be kept only for the same account: changing the sender name. */
export function canKeepSecret(
  existing: Pick<SmsConnection, 'provider' | 'login'> | null,
  input: Pick<SmsConnectionInput, 'provider' | 'login'>,
): boolean {
  return (
    existing !== null &&
    existing.provider === input.provider &&
    existing.login === input.login
  );
}

/** Null (no name yet) is allowed; a name must be one the service is ready to send from. */
export function isSenderAllowed(
  sender: string | null,
  senders: SmsSender[],
): boolean {
  return (
    sender === null ||
    senders.some((item) => item.ready && item.name === sender)
  );
}

/** A failed login check as an API error; the service's reason goes in the payload. */
export function checkFailure(reason: SmsErrorCode): AppException {
  return reason === SmsErrorCode.UNAVAILABLE
    ? new AppException(
        ErrorCode.SMS_PROVIDER_UNAVAILABLE,
        HttpStatus.BAD_GATEWAY,
        { reason },
      )
    : new AppException(ErrorCode.SMS_AUTH_FAILED, HttpStatus.BAD_REQUEST, {
        reason,
      });
}
