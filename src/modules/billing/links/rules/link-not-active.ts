import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';

export const linkNotActive = (): AppException =>
  new AppException(ErrorCode.PAYMENT_LINK_NOT_ACTIVE, HttpStatus.CONFLICT);
