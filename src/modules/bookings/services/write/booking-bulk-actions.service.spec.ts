import { ForbiddenException, HttpStatus, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BulkBookingIdsDto } from '../../dto/bulk-booking-ids.dto.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingBulkActionsService } from './booking-bulk-actions.service.js';

const ids = [1, 2, 3, 4].map(
  (n) => `00000000-0000-4000-8000-00000000000${n}`,
);
const token = { locationMemberships: [], brandMemberships: [] } as never;

function setup(statuses: Record<string, BookingStatus | 'missing'>) {
  const read = {
    findByIdInLocation: vi.fn(async (_l: string, id: string) => {
      if (statuses[id] === 'missing') throw new NotFoundException();
      return {
        id,
        status: statuses[id],
        startAt: new Date(Date.now() + 3_600_000),
      };
    }),
  };
  const access = {
    assertStatusChange: vi.fn().mockResolvedValue(undefined),
    assertCancel: vi.fn().mockResolvedValue(undefined),
  };
  const lifecycle = {
    updateStatus: vi.fn().mockResolvedValue(undefined),
    cancel: vi.fn().mockResolvedValue(undefined),
  };
  const service = new BookingBulkActionsService(
    read as never,
    access as never,
    lifecycle as never,
  );
  return { service, access, lifecycle };
}

describe('BookingBulkActionsService', () => {
  it('confirms waiting bookings and skips the rest with a reason', async () => {
    const { service, lifecycle } = setup({
      [ids[0]]: BookingStatus.PENDING,
      [ids[1]]: BookingStatus.CONFIRMED,
      [ids[2]]: BookingStatus.CANCELLED,
      [ids[3]]: 'missing',
    });
    const result = await service.confirm('loc', ids, token);
    expect(result.done).toEqual([ids[0], ids[1]]);
    expect(result.skipped).toEqual([
      { id: ids[2], reason: ErrorCode.BOOKING_CANNOT_CONFIRM.code },
      { id: ids[3], reason: 'NOT_FOUND' },
    ]);
    expect(lifecycle.updateStatus).toHaveBeenCalledTimes(2);
  });

  it('keeps going after a failed booking', async () => {
    const { service, lifecycle } = setup({
      [ids[0]]: BookingStatus.PENDING,
      [ids[1]]: BookingStatus.PENDING,
    });
    lifecycle.cancel.mockRejectedValueOnce(
      new AppException(ErrorCode.BOOKING_ALREADY_CANCELLED, HttpStatus.CONFLICT),
    );
    const result = await service.cancel(
      'loc',
      { bookingIds: [ids[0], ids[1]], reason: 'sick' },
      token,
    );
    expect(result.done).toEqual([ids[1]]);
    expect(result.skipped).toEqual([
      { id: ids[0], reason: ErrorCode.BOOKING_ALREADY_CANCELLED.code },
    ]);
    expect(lifecycle.cancel).toHaveBeenCalledTimes(2);
  });

  it('skips a booking the caller may not manage', async () => {
    const { service, access, lifecycle } = setup({
      [ids[0]]: BookingStatus.PENDING,
    });
    access.assertCancel.mockRejectedValueOnce(new ForbiddenException());
    const result = await service.cancel('loc', { bookingIds: [ids[0]] }, token);
    expect(result.skipped).toEqual([{ id: ids[0], reason: 'FORBIDDEN' }]);
    expect(lifecycle.cancel).not.toHaveBeenCalled();
  });
});

describe('BulkBookingIdsDto', () => {
  const errors = (bookingIds: unknown) =>
    validate(plainToInstance(BulkBookingIdsDto, { bookingIds }));

  it('accepts 1 to 200 unique ids', async () => {
    expect(await errors([ids[0]])).toHaveLength(0);
  });

  it('rejects more than 200, none and duplicates', async () => {
    const many = Array.from(
      { length: 201 },
      (_, n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    );
    expect(await errors(many)).toHaveLength(1);
    expect(await errors([])).toHaveLength(1);
    expect(await errors([ids[0], ids[0]])).toHaveLength(1);
  });
});
