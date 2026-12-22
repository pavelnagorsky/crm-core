import { Injectable } from '@nestjs/common';
import { Location } from '@prisma/client';
import { BookingsFacade } from '../../../bookings/bookings.facade.js';
import { BookingWithItems } from '../../../bookings/interfaces/booking-with-items.interface.js';
import { PendingNotice } from '../../../client-notifications/interfaces/pending-notice.interface.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { clientNoticeText } from '../../format/client-notice-text.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import { toolError, toolText } from '../../utils/tool-result.js';
import { bookingLine } from '../operations/booking-line.js';

/** The booking at the version the model saw, or the answer that it has changed since. */
export type ShownBooking =
  | { booking: BookingWithItems }
  | { refusal: ToolResult };

/** What the booking actions share: the booking line, the answer after a write and the answer to an old version. */
@Injectable()
export class BookingActionSupport {
  constructor(
    private readonly bookings: BookingsFacade,
    private readonly locale: LocaleService,
    private readonly links: CabinetLinks,
  ) {}

  /** The booking of the location; 404 for another location, as the cabinet route. */
  find(location: Location, bookingId: string): Promise<BookingWithItems> {
    return this.bookings.findByIdInLocation(location.id, bookingId);
  }

  /**
   * The booking of the location if it is still at the version the model saw. `atShownVersion` alone is not enough: it only
   * takes the shown version, and the refusal would come from the lock after the checks.
   */
  async findShown(
    location: Location,
    ref: { booking_id: string; version: number },
    now: Date,
  ): Promise<ShownBooking> {
    const booking = await this.find(location, ref.booking_id);
    return booking.version === ref.version
      ? { booking }
      : { refusal: this.staleAnswer(booking, location, now) };
  }

  /** The line of list_bookings with the day: what the model shows and sends back. */
  line(booking: BookingWithItems, location: Location, now: Date): string {
    return bookingLine(booking, {
      timezone: location.timezone,
      currency: location.currency,
      now,
      withDay: true,
      statuses: this.locale.get().assistantBookingStatus,
    });
  }

  /**
   * After a write: what happened, the booking with its new version, whether the client hears of it and the link.
   * The version is read again, as the cabinet routes answer it.
   */
  async done(
    head: string,
    booking: BookingWithItems,
    location: Location,
    now: Date,
    notice: string,
  ): Promise<ToolResult> {
    const version = await this.bookings.versionOf(booking.id);
    return toolText(
      [
        head,
        this.line({ ...booking, version }, location, now),
        notice,
        this.links.check(this.links.booking(location.id, booking.id)),
      ],
      { targetId: booking.id },
    );
  }

  /** «Клиент получит уведомление о переносе ...» or that none goes. */
  noticeText(
    notice: PendingNotice | null,
    location: Location,
    now: Date,
  ): string {
    return clientNoticeText(notice, location.timezone, now);
  }

  /**
   * The booking changed after the model saw it: nothing is written, the answer gives it as it is now. The model
   * checks with the person and repeats the call with the new version.
   */
  async stale(
    location: Location,
    bookingId: string,
    now: Date,
  ): Promise<ToolResult> {
    return this.staleAnswer(await this.find(location, bookingId), location, now);
  }

  private staleAnswer(
    current: BookingWithItems,
    location: Location,
    now: Date,
  ): ToolResult {
    return toolError(
      `Запись изменилась после того, как вы её видели. Ничего не изменено. Сейчас: ${this.line(current, location, now)} Проверьте с клиентом и повторите с version=${current.version}.`,
      ErrorCode.BOOKING_CONCURRENT_UPDATE.code,
    );
  }

  /** The write lock refused the version: someone changed the booking between the read and the write. */
  isStale(error: unknown): boolean {
    return (
      error instanceof AppException &&
      error.errorCode === ErrorCode.BOOKING_CONCURRENT_UPDATE.code
    );
  }
}
