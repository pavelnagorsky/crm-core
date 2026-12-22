import { HttpException, HttpStatus } from '@nestjs/common';
import { OAuthErrorCode } from '../enums/oauth-error-code.enum.js';

/**
 * An OAuth error answer `{ error, error_description }` (RFC 6749, section 5.2). `OAuthExceptionFilter` writes it as
 * is; `invalid_client` is 401 by the RFC, the rest 400.
 */
export function oauthError(
  code: OAuthErrorCode,
  description?: string,
): HttpException {
  const status =
    code === OAuthErrorCode.INVALID_CLIENT
      ? HttpStatus.UNAUTHORIZED
      : HttpStatus.BAD_REQUEST;
  return new HttpException(
    description
      ? { error: code, error_description: description }
      : { error: code },
    status,
  );
}
