import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';

export function requestNotFound(): AppException {
  return new AppException(
    ErrorCode.PLATFORM_REQUEST_NOT_FOUND,
    HttpStatus.NOT_FOUND,
  );
}
