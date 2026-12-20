import {
  ForbiddenException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BulkBookingIdsDto } from '../../dto/bulk-booking-ids.dto.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingBulkActionsService } from './booking-bulk-actions.service.js';

const ids = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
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
    assertManageParticipant: vi.fn().mockResolvedValue('own-staff'),
  };
  const lifecycle = {
    updateStatus: vi.fn().mockResolvedValue(undefined),
    cancel: vi.fn().mockResolvedValue(undefined),
  };
  const payment = { pay: vi.fn().mockResolvedValue(undefined) };
  const service = new BookingBulkActionsService(
    read as never,
    access as never,
    lifecycle as never,
    payment as never,
  );
  return { service, access, lifecycle, payment };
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

  it('completes the visits that wait and skips cancelled and missed ones', async () => {
    const { service, lifecycle } = setup({
      [ids[0]]: BookingStatus.CONFIRMED,
      [ids[1]]: BookingStatus.COMPLETED,
      [ids[2]]: BookingStatus.CANCELLED,
      [ids[3]]: BookingStatus.NO_SHOW,
    });
    const result = await service.complete('loc', ids, token);
    expect(result.done).toEqual([ids[0], ids[1]]);
    const reason = ErrorCode.BOOKING_CANNOT_COMPLETE.code;
    expect(result.skipped).toEqual([
      { id: ids[2], reason },
      { id: ids[3], reason },
    ]);
    expect(lifecycle.updateStatus).toHaveBeenCalledTimes(2);
  });

  it('pays every visit with its own key and only when it has no payment', async () => {
    const { service, payment } = setup({
      [ids[0]]: BookingStatus.COMPLETED,
      [ids[1]]: BookingStatus.COMPLETED,
    });
    payment.pay.mockRejectedValueOnce(
      new AppException(ErrorCode.PAYMENT_ALREADY_RECORDED, HttpStatus.CONFLICT),
    );
    const result = await service.pay(
      'loc',
      { bookingIds: [ids[0], ids[1]], method: 'CASH', idempotencyKey: 'key' },
      token,
    );
    expect(result).toEqual({
      done: [ids[1]],
      skipped: [
        { id: ids[0], reason: ErrorCode.PAYMENT_ALREADY_RECORDED.code },
      ],
    });
    expect(payment.pay.mock.calls.map((call) => call[1])).toMatchObject([
      { expectNoPayment: true, idempotencyKey: `key:${ids[0]}` },
      { expectNoPayment: true, idempotencyKey: `key:${ids[1]}` },
    ]);
    expect(payment.pay.mock.calls[0].slice(3)).toEqual([false, 'own-staff']);
  });

  it('keeps going after a failed booking', async () => {
    const { service, lifecycle } = setup({
      [ids[0]]: BookingStatus.PENDING,
      [ids[1]]: BookingStatus.PENDING,
    });
    lifecycle.cancel.mockRejectedValueOnce(
      new AppException(
        ErrorCode.BOOKING_ALREADY_CANCELLED,
        HttpStatus.CONFLICT,
      ),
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
