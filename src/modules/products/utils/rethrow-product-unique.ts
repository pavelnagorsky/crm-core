import { HttpStatus } from '@nestjs/common';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';

export function rethrowProductUnique(error: any): void {
  if (error?.code !== PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION) return;
  const target = String(error?.meta?.target ?? '');
  throw new AppException(
    target.includes('barcode')
      ? ErrorCode.PRODUCT_BARCODE_EXISTS
      : ErrorCode.PRODUCT_SKU_EXISTS,
    HttpStatus.CONFLICT,
  );
}
