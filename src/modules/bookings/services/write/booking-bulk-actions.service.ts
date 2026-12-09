import { HttpStatus, Injectable } from '@nestjs/common';
import { CancelledBy } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { BulkCancelBookingsDto } from '../../dto/bulk-cancel-bookings.dto.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BulkBookingResult } from '../../interfaces/bulk-booking-result.interface.js';
import { bulkSkipReason } from '../../rules/bulk-booking-skip.rules.js';
import { BookingAccessService } from '../booking-access.service.js';
import { BookingReadService } from '../read/booking-read.service.js';
import { BookingLifecycleService } from './booking-lifecycle.service.js';

/**
 * Confirm or cancel several bookings of a location. Each booking is its own
 * transaction: one refusal never rolls back the others.
 */
@Injectable()
export class BookingBulkActionsService {
  constructor(
    private readonly read: BookingReadService,
    private readonly access: BookingAccessService,
    private readonly lifecycle: BookingLifecycleService,
  ) {}

  confirm(
    locationId: string,
    ids: string[],
    token: TokenPayloadDto,
  ): Promise<BulkBookingResult> {
    const actor = auditActorFromToken(token, locationId);
    return this.each(ids, async (id) => {
      const current = await this.read.findByIdInLocation(locationId, id);
      await this.access.assertStatusChange(
        token,
        current,
        BookingStatus.CONFIRMED,
      );
      // Only a waiting booking before its start is confirmed: a cancelled, completed or started one is not.
      const confirmable =
        current.status === BookingStatus.CONFIRMED ||
        (current.status === BookingStatus.PENDING &&
          current.startAt > new Date());
      if (!confirmable)
        throw new AppException(
          ErrorCode.BOOKING_CANNOT_CONFIRM,
          HttpStatus.CONFLICT,
        );
      await this.lifecycle.updateStatus(current, actor, {
        status: BookingStatus.CONFIRMED,
      });
    });
  }

  cancel(
    locationId: string,
    dto: BulkCancelBookingsDto,
    token: TokenPayloadDto,
  ): Promise<BulkBookingResult> {
    const actor = auditActorFromToken(token, locationId);
    const { reason, initiator } = dto;
    return this.each(dto.bookingIds, async (id) => {
      const current = await this.read.findByIdInLocation(locationId, id);
      await this.access.assertCancel(token, current);
      await this.lifecycle.cancel(current, actor, CancelledBy.STAFF, {
        reason,
        initiator,
      });
    });
  }

  private async each(
    ids: string[],
    action: (id: string) => Promise<void>,
  ): Promise<BulkBookingResult> {
    const result: BulkBookingResult = { done: [], skipped: [] };
    for (const id of ids) {
      try {
        await action(id);
        result.done.push(id);
      } catch (error) {
        result.skipped.push({ id, reason: bulkSkipReason(error) });
      }
    }
    return result;
  }
}
