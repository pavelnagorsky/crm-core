import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { UpdateBookingItemPriceDto } from '../dto/update-booking-item-price.dto.js';
import { UpdateBookingDto } from '../dto/update-booking.dto.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { BookingWriteWarning } from '../enums/booking-write-warning.enum.js';

/**
 * The item price patches of an edit. The dialog sends every price back: the price of an item
 * without a custom one, unchanged, is not a custom price (an abonement visit at 0.00 stays by
 * the abonement). An unknown item is 404 BOOKING_ITEM_NOT_FOUND.
 */
export function bookingPricePatches(
  old: BookingWithItems,
  dto: Pick<UpdateBookingDto, 'items'>,
): UpdateBookingItemPriceDto[] {
  const patches = dto.items ?? [];
  if (patches.length === 0) return [];
  const known = new Map(old.items.map((item) => [item.id, item]));
  return patches.map((patch) => {
    const item = known.get(patch.id);
    if (!item)
      throw new AppException(
        ErrorCode.BOOKING_ITEM_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return item.customPrice === null &&
      patch.customPrice != null &&
      new Prisma.Decimal(patch.customPrice).equals(item.chargedPrice)
      ? { ...patch, customPrice: null }
      : patch;
  });
}

/** The edit moves the booking: another start, end or staff member. */
export function editMovesBooking(
  dto: Pick<
    UpdateBookingDto,
    'startAt' | 'endAt' | 'staffId' | 'staffAssignments'
  >,
): boolean {
  return (
    dto.endAt !== undefined ||
    dto.startAt !== undefined ||
    dto.staffId !== undefined ||
    Boolean(dto.staffAssignments?.length)
  );
}

/**
 * A new length (items[].durationMinutes or a custom end of an hourly line) or new guests
 * (items[].people) drop the custom price of the line unless the same patch sets one.
 */
export function customPriceResetWarnings(
  old: BookingWithItems,
  updated: Pick<BookingWithItems, 'items'>,
  dto: Pick<UpdateBookingDto, 'items'>,
): BookingWriteWarning[] {
  const reset = updated.items.some((item) => {
    const before = old.items.find((entry) => entry.id === item.id);
    return (
      before !== undefined &&
      before.customPrice !== null &&
      item.customPrice === null &&
      (before.serviceDuration !== item.serviceDuration ||
        before.people !== item.people) &&
      !dto.items?.some(
        (patch) => patch.id === item.id && patch.customPrice !== undefined,
      )
    );
  });
  return reset ? [BookingWriteWarning.CUSTOM_PRICE_RESET] : [];
}
