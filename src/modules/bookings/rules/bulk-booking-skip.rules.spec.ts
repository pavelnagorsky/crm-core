import { ForbiddenException, HttpStatus, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { bulkSkipReason } from './bulk-booking-skip.rules.js';

describe('bulkSkipReason', () => {
  it('uses the error code of an AppException', () => {
    const error = new AppException(
      ErrorCode.BOOKING_ALREADY_CANCELLED,
      HttpStatus.CONFLICT,
    );
    expect(bulkSkipReason(error)).toBe(error.errorCode);
  });

  it('maps not found and forbidden', () => {
    expect(bulkSkipReason(new NotFoundException())).toBe('NOT_FOUND');
    expect(bulkSkipReason(new ForbiddenException())).toBe('FORBIDDEN');
  });

  it('rethrows an unexpected error', () => {
    expect(() => bulkSkipReason(new Error('db down'))).toThrow('db down');
  });
});
