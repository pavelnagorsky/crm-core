import { StaffNotificationKind } from '@prisma/client';
import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { BookingLatenessService } from '../../booking-lateness/services/booking-lateness.service.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { StaffNoticeCardPayload } from '../interfaces/staff-notice-card-payload.interface.js';
import { StaffNoticeCardAccess } from './staff-notice-card-access.service.js';
import { StaffNoticeReader } from './staff-notice-reader.service.js';

/** «Ждём» on the card of a client who is late. */
@Injectable()
export class LateClientAnswers {
  constructor(
    private readonly cards: TelegramCardsService,
    private readonly access: StaffNoticeCardAccess,
    private readonly reader: StaffNoticeReader,
    private readonly lateness: BookingLatenessService,
  ) {}

  /** False: somebody has answered before. */
  async wait(
    cardId: string,
    userId: string,
    now = new Date(),
  ): Promise<boolean> {
    const own = await this.cards.findOwn(cardId, userId);
    const card = own?.kind === (TelegramCardKind.NOTICE as string) ? own : null;
    const [booking, viewer] = await Promise.all([
      card?.bookingId ? this.reader.cardBooking(card.bookingId) : null,
      card && this.access.viewer(card, userId),
    ]);
    if (
      !card ||
      !viewer ||
      !booking ||
      booking.deleted ||
      !this.access.seesBooking(viewer, booking)
    )
      throw new NotFoundException('Card not found');
    const { data } = card.payload as unknown as StaffNoticeCardPayload;
    const actions = await this.access.actions(viewer, booking, data, now);
    if (
      actions.includes('wait') &&
      data.kind === StaffNotificationKind.CLIENT_LATE &&
      (await this.lateness.answer(
        booking,
        data.lateMinutes!,
        auditActorFromToken(viewer.principal, booking.locationId),
        now,
      ))
    )
      return true;
    if ((await this.reader.cardBooking(booking.id))?.late?.answer) return false;
    // The visit was moved or closed since, the client has said other minutes, or the person does not manage it any more.
    throw new AppException(ErrorCode.CLIENT_NOT_LATE, HttpStatus.CONFLICT);
  }
}
