import { Injectable } from '@nestjs/common';
import { BookingItem, Location } from '@prisma/client';
import { BookingsFacade } from '../../../bookings/bookings.facade.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { BookingWithItems } from '../../../bookings/interfaces/booking-with-items.interface.js';
import { PendingNotice } from '../../../client-notifications/interfaces/pending-notice.interface.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { timeText, weekdayDayText } from '../../../../shared/time/date-text.js';
import { ToolPreview } from '../../interfaces/tool-preview.interface.js';
import { namesText } from '../../format/names-text.js';
import { moneyText } from '../../format/money-text.js';
import { clientNoticeText } from '../../format/client-notice-text.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import { toolRefusal, toolText } from '../../utils/tool-result.js';
import { bookingLine } from '../operations/booking-line.js';

/** The visit an action may change, as the person saw it, or why it may not. */
export type CheckedBooking<Dto> =
  | { location: Location; current: BookingWithItems; dto: Dto }
  | { refusal: ToolResult };

/** The booking at the version the model saw, or the answer that it has changed since. */
export type ShownBooking =
  { booking: BookingWithItems } | { refusal: ToolResult };

/** «Среда, 23 декабря · 13:00-14:00» */
export const cardWhen = (day: string, from: string, to: string) =>
  `${day.charAt(0).toUpperCase()}${day.slice(1)} · ${from}-${to}`;

/** YYYY-MM-DDTHH:mm in the zone of the location, as `start_at` of the tools. */
export const localStart = (
  startAt: Date,
  { timezone }: Pick<Location, 'timezone'>,
) =>
  `${TimeUtils.zonedDateStr(startAt, timezone)}T${timeText(startAt, timezone)}`;

/** «Среда, 23 декабря · 13:00-14:00» of a booking, as in the cards of the notifications. */
export const bookingWhen = (
  startAt: Date,
  endAt: Date,
  { timezone }: Pick<Location, 'timezone'>,
  now: Date,
) =>
  cardWhen(
    weekdayDayText(TimeUtils.zonedDateStr(startAt, timezone), timezone, now),
    timeText(startAt, timezone),
    timeText(endAt, timezone),
  );

type CardLine = Pick<
  BookingItem,
  'serviceTitle' | 'staffName' | 'abonementAccountId'
>;

/** «Маникюр, Педикюр», «Мария, 50,00 BYN» and what goes by an abonement, of a card. */
export function serviceLines(
  items: readonly CardLine[],
  total: Parameters<typeof moneyText>[0],
  { currency }: Pick<Location, 'currency'>,
): string[] {
  const titles = (lines: readonly CardLine[]) =>
    namesText(lines.map((item) => item.serviceTitle));
  const covered = items.filter((item) => item.abonementAccountId);
  const lines = [
    titles(items),
    `${namesText(items.map((item) => item.staffName))}, ${moneyText(total, currency)}`,
  ];
  if (covered.length)
    lines.push(
      covered.length === items.length
        ? 'По абонементу'
        : `По абонементу: ${titles(covered)}`,
    );
  return lines;
}

/** What the booking actions share: the booking line, the answer after a write and the answer to an old version. */
@Injectable()
export class BookingActionSupport {
  constructor(
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly locale: LocaleService,
    private readonly links: CabinetLinks,
  ) {}

  /** The booking of the location the person may see: 404 for another location, 403 for a colleague's, as the cabinet. */
  private async find(
    user: TokenPayloadDto,
    location: Location,
    bookingId: string,
  ): Promise<BookingWithItems> {
    const booking = await this.bookings.findByIdInLocation(
      location.id,
      bookingId,
    );
    await this.access.assertRead(user, booking);
    return booking;
  }

  /**
   * The booking of the location if it is still at the version the model saw. `atShownVersion` alone is not enough: it only
   * takes the shown version, and the refusal would come from the lock after the checks.
   */
  async findShown(
    user: TokenPayloadDto,
    location: Location,
    ref: { booking_id: string; version: number },
    now: Date,
  ): Promise<ShownBooking> {
    const booking = await this.find(user, location, ref.booking_id);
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
      { targetId: booking.id, notice },
    );
  }

  /** The booking in the words of a card: who, when, what, with whom and for how much. */
  facts(
    booking: BookingWithItems,
    location: Location,
    now: Date,
  ): Pick<ToolPreview, 'subject' | 'when' | 'lines' | 'place'> {
    const total = booking.items.reduce(
      (sum, item) => sum.plus(item.customPrice ?? item.chargedPrice),
      MoneyUtils.decimal(0),
    );
    return {
      subject:
        `${booking.clientFirstName} ${booking.clientLastName}`.trim() ||
        'Клиент без имени',
      when: bookingWhen(booking.startAt, booking.endAt, location, now),
      lines: serviceLines(booking.items, total, location),
      place: location.name,
    };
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
    user: TokenPayloadDto,
    location: Location,
    bookingId: string,
    now: Date,
  ): Promise<ToolResult> {
    return this.staleAnswer(
      await this.find(user, location, bookingId),
      location,
      now,
    );
  }

  private staleAnswer(
    current: BookingWithItems,
    location: Location,
    now: Date,
  ): ToolResult {
    return toolRefusal(
      'Запись уже изменили. Посмотрите её ещё раз.',
      ErrorCode.BOOKING_CONCURRENT_UPDATE.code,
      `Сейчас: ${this.line(current, location, now)} Проверьте с клиентом и повторите с version=${current.version}.`,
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
