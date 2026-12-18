import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { PrismaErrorCode } from '../../../shared/database/prisma-error-codes.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';

/**
 * Runs a write of StaffService rows; the composite foreign keys (staff kind = service performer kind) turn a service
 * of the other kind into 409 SERVICE_PERFORMER_KIND_MISMATCH.
 */
export async function mapPerformerKindMismatch<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isKindKeyViolation(error))
      throw new AppException(
        ErrorCode.SERVICE_PERFORMER_KIND_MISMATCH,
        HttpStatus.CONFLICT,
      );
    throw error;
  }
}

const KIND_KEYS = ['StaffService_serviceId_kind_fkey', 'StaffService_staffId_kind_fkey'];

function isKindKeyViolation(error: unknown): boolean {
  const known = error as { code?: string; meta?: Record<string, unknown> };
  if (known?.code !== PrismaErrorCode.FOREIGN_KEY_VIOLATION) return false;
  const text = JSON.stringify(known.meta ?? {});
  return KIND_KEYS.some((key) => text.includes(key));
}
