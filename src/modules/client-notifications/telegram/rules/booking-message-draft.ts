import { ClientBotMessageDraft } from '../../../client-bot/interfaces/client-bot-message-draft.interface.js';
import { BookingMessageKind } from '../enums/booking-message-kind.enum.js';
import { BookingMessagePayload } from '../interfaces/booking-message-payload.interface.js';

/**
 * A message of a bot about a visit as the person has just left it. The version of the booking makes the key: the same
 * step is told once, and moving there and back again is told every time.
 */
export function bookingMessageDraft(
  chatId: string,
  kind: BookingMessageKind,
  booking: { id: string; startAt: Date; version: number },
): ClientBotMessageDraft {
  return {
    chatId,
    kind,
    bookingId: booking.id,
    payload: bookingMessagePayload(booking),
    dedupeKey: `${booking.id}:${kind}:${booking.version}:${chatId}`,
    expiresAt: booking.startAt,
  };
}

export function bookingMessagePayload(
  booking: { startAt: Date },
  previousStartAt: Date | null = null,
) {
  return {
    startAt: booking.startAt.toISOString(),
    ...(previousStartAt && { previousStartAt: previousStartAt.toISOString() }),
  } satisfies BookingMessagePayload;
}
