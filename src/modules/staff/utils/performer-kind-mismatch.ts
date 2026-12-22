import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { isForeignKeyViolationOf } from '../../../shared/database/errors/foreign-key-violation.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';

/** The composite foreign keys of StaffService: the staff kind equals the service performer kind. */
const KIND_KEYS = [
  'StaffService_serviceId_kind_fkey',
  'StaffService_staffId_kind_fkey',
] as const;

/** Runs a write of StaffService rows; a service of the other kind is 409 SERVICE_PERFORMER_KIND_MISMATCH. */
export async function mapPerformerKindMismatch<T>(
  write: () => Promise<T>,
): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isForeignKeyViolationOf(error, KIND_KEYS))
      throw new AppException(
        ErrorCode.SERVICE_PERFORMER_KIND_MISMATCH,
        HttpStatus.CONFLICT,
      );
    throw error;
  }
}
