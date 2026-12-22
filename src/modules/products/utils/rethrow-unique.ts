import { HttpStatus } from '@nestjs/common';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';

export function rethrowUnique(
  error: any,
  code: (typeof ErrorCode)[keyof typeof ErrorCode],
): void {
  if (error?.code === PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION) {
    throw new AppException(code, HttpStatus.CONFLICT);
  }
}
