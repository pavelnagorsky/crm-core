import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';

/** A button outlives the paid time of its business; the bot tells which business it is about by the payload. */
export const brandClosed = (brandId: string) =>
  new AppException(ErrorCode.TELEGRAM_BRAND_CLOSED, HttpStatus.CONFLICT, {
    brandId,
  });
