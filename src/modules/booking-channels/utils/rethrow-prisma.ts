import { HttpStatus } from '@nestjs/common';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { isUniqueViolationOf } from '../../../shared/database/errors/unique-violation.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCodeEntry } from '../../../shared/interfaces/error-code-entry.interface.js';
import { ChannelUniqueIndex } from '../interfaces/channel-unique-index.interface.js';

/** The violated unique index of the channel as its 409, a missing row as 404; anything else as is. */
export function rethrowPrisma(
  error: unknown,
  unique: ChannelUniqueIndex,
  missing: ErrorCodeEntry,
): never {
  if (isUniqueViolationOf(error, unique.field, unique.index))
    throw new AppException(unique.code, HttpStatus.CONFLICT);
  const code =
    typeof error === 'object' && error && 'code' in error
      ? (error as { code?: string }).code
      : undefined;
  if (code === PrismaErrorCode.RECORD_NOT_FOUND)
    throw new AppException(missing, HttpStatus.NOT_FOUND);
  throw error;
}
