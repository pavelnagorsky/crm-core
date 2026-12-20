import { HttpStatus, Injectable } from '@nestjs/common';
import { CancelledBy } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { PaymentInputMethod } from '../../../payments/enums/payment-input-method.enum.js';
import { BulkCancelBookingsDto } from '../../dto/bulk-cancel-bookings.dto.js';
import { BulkPayBookingsDto } from '../../dto/bulk-pay-bookings.dto.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { ACTIVE_BOOKING_STATUSES } from '../../rules/booking-cron.rules.js';
import { BulkBookingResult } from '../../interfaces/bulk-booking-result.interface.js';
import { bulkSkipReason } from '../../rules/bulk-booking-skip.rules.js';
import { BookingAccessService } from '../booking-access.service.js';
import { BookingReadService } from '../read/booking-read.service.js';
import { BookingLifecycleService } from './booking-lifecycle.service.js';
import { BookingPaymentService } from './booking-payment.service.js';

/**
 * Confirm, complete, pay or cancel several bookings of a location. Each booking is its own
 * transaction: one refusal never rolls back the others.
 */
@Injectable()
export class BookingBulkActionsService {
  constructor(
    private readonly read: BookingReadService,
    private readonly access: BookingAccessService,
    private readonly lifecycle: BookingLifecycleService,
    private readonly payment: BookingPaymentService,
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

  /** «Все пришли»: started visits that still wait become completed; completed ones count as done. */
  complete(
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
        BookingStatus.COMPLETED,
      );
      if (
        current.status !== BookingStatus.COMPLETED &&
        !ACTIVE_BOOKING_STATUSES.includes(current.status as BookingStatus)
      )
        throw new AppException(
          ErrorCode.BOOKING_CANNOT_COMPLETE,
          HttpStatus.CONFLICT,
        );
      await this.lifecycle.updateStatus(current, actor, {
        status: BookingStatus.COMPLETED,
      });
    });
  }

  /**
   * One way of payment for every booking, each for its whole amount due. A booking with a payment
   * is skipped, not paid again; a retry with the same key returns the payments of the first one.
   */
  pay(
    locationId: string,
    dto: BulkPayBookingsDto,
    token: TokenPayloadDto,
  ): Promise<BulkBookingResult> {
    const actor = auditActorFromToken(token, locationId);
    return this.each(dto.bookingIds, async (id) => {
      const current = await this.read.findByIdInLocation(locationId, id);
      const ownStaffId = await this.access.assertManageParticipant(
        token,
        current,
      );
      await this.payment.pay(
        current,
        {
          method: PaymentInputMethod[dto.method],
          expectNoPayment: true,
          expectedVersion: current.version,
          idempotencyKey: `${dto.idempotencyKey}:${id}`,
        },
        actor,
        false,
        ownStaffId,
      );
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
