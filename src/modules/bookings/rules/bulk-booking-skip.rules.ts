import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';

/** Skip reason of a booking that failed in a bulk action; unknown errors are not hidden. */
export function bulkSkipReason(error: unknown): string {
  if (error instanceof AppException) return error.errorCode;
  if (error instanceof NotFoundException) return 'NOT_FOUND';
  if (error instanceof ForbiddenException) return 'FORBIDDEN';
  throw error;
}
