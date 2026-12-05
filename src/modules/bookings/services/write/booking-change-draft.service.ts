import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { UpdateBookingDto } from '../../dto/update-booking.dto.js';
import { BookingChannel } from '../../enums/booking-channel.enum.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { itemsInterval, withItemWrites } from '../../rules/booking-draft.rules.js';
import { canHaveStatus } from '../../rules/booking-initial-status.rules.js';
import {
  bookingPricePatches,
  editMovesBooking,
} from '../../rules/booking-price-patches.rules.js';
import { assertRepricingAllowed } from '../../rules/booking-repricing.rules.js';
import { completesOnPayment } from '../../rules/visit-payment-due.rules.js';
import { BookingClientLinkService } from './booking-client-link.service.js';
import { BookingRepricingService } from './booking-repricing.service.js';
import { BookingRescheduleService } from './booking-reschedule.service.js';

/**
 * A booking as a staff action would leave it, built in memory by the same preparation the action
 * runs before its transaction (moved items, price patches, repricing, completion by payment);
 * nothing is written. For previews such as the payroll correction of a closed period
 * (docs/refactoring-plan.md, D3). Checks the action would fail on fail here the same way.
 */
@Injectable()
export class BookingChangeDraftService {
  constructor(
    private readonly reschedule: BookingRescheduleService,
    private readonly repricing: BookingRepricingService,
    private readonly clientLink: BookingClientLinkService,
  ) {}

  /** PUT bookings/:id, a move included. */
  async update(
    old: BookingWithItems,
    dto: UpdateBookingDto,
  ): Promise<BookingWithItems> {
    if (dto.isCustomTime === true && old.channel !== BookingChannel.MANUAL)
      throw new AppException(
        ErrorCode.BOOKING_CUSTOM_TIME_MANUAL_ONLY,
        HttpStatus.BAD_REQUEST,
      );
    assertRepricingAllowed(old, dto.pricing);
    const patches = bookingPricePatches(old, dto);
    const items = editMovesBooking(dto)
      ? await this.reschedule.plannedItems(old, dto)
      : old.items;
    const link = await this.clientLink.resolve(old, dto, { create: false });
    const clientId = link ? link.clientId : old.clientId;
    const repricing = await this.repricing.plan(
      old,
      dto.items ? { ...dto, items: patches } : dto,
      items,
      clientId,
    );
    const priced = withItemWrites(
      items,
      this.repricing.bookingWrite(repricing, patches),
    );
    const { startAt, endAt } = itemsInterval(priced);
    // A payment in the same request completes a visit that has started.
    const status =
      dto.payment && completesOnPayment({ status: old.status, startAt }, new Date())
        ? BookingStatus.COMPLETED
        : old.status;
    return {
      ...old,
      clientId,
      startAt,
      endAt,
      status,
      promoCode: repricing ? repricing.promoCode : old.promoCode,
      items: priced,
    };
  }

  /** PATCH bookings/:id/status. */
  status(old: BookingWithItems, status: BookingStatus): BookingWithItems {
    if (status === old.status) return old;
    if (!canHaveStatus(status, old.startAt, new Date()))
      throw new AppException(
        ErrorCode.BOOKING_STATUS_BEFORE_START,
        HttpStatus.BAD_REQUEST,
      );
    return { ...old, status };
  }

  /** POST bookings/:id/cancel. */
  cancel(old: BookingWithItems): BookingWithItems {
    if (old.status === BookingStatus.CANCELLED)
      throw new AppException(
        ErrorCode.BOOKING_ALREADY_CANCELLED,
        HttpStatus.CONFLICT,
      );
    return { ...old, status: BookingStatus.CANCELLED, cancelledAt: new Date() };
  }

  /** DELETE bookings/:id. */
  delete(old: BookingWithItems): BookingWithItems {
    return { ...old, deletedAt: new Date() };
  }
}
