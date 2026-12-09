import {
  AuditActorRole,
  BookingStatus,
  BookingStatusStep,
  CancellationInitiator,
  CancelledBy,
} from '@prisma/client';
import { BookingCancellationDto } from './booking-cancellation.dto.js';

const cancelledAt = new Date('2026-12-02T15:20:00.000Z');

function step(
  status: BookingStatus,
  actorName: string | null,
): BookingStatusStep {
  return {
    id: `${status}-${actorName}`,
    bookingId: 'b1',
    status,
    at: cancelledAt,
    actorName,
    actorRole: AuditActorRole.CLIENT,
    automatic: false,
  };
}

describe('BookingCancellationDto', () => {
  it('describes a cancellation by the client link with the last cancelling step', () => {
    expect(
      BookingCancellationDto.fromBooking(
        {
          status: BookingStatus.CANCELLED,
          cancelledAt,
          cancelledBy: CancelledBy.CLIENT,
          cancellationInitiator: CancellationInitiator.CLIENT,
          cancellationReason: 'Заболела',
        },
        [
          step(BookingStatus.CONFIRMED, 'Ирина'),
          step(BookingStatus.CANCELLED, 'Старая отмена'),
          step(BookingStatus.CONFIRMED, 'Ирина'),
          step(BookingStatus.CANCELLED, 'Жанна Борисова'),
        ],
      ),
    ).toEqual({
      at: cancelledAt.toISOString(),
      initiator: CancellationInitiator.CLIENT,
      via: 'CLIENT_LINK',
      actorName: 'Жанна Борисова',
      reason: 'Заболела',
    });
  });

  it('keeps the client as initiator when staff cancel at the client request', () => {
    expect(
      BookingCancellationDto.fromBooking(
        {
          status: BookingStatus.CANCELLED,
          cancelledAt,
          cancelledBy: CancelledBy.STAFF,
          cancellationInitiator: CancellationInitiator.CLIENT,
          cancellationReason: null,
        },
        [],
      ),
    ).toMatchObject({ initiator: 'CLIENT', via: 'STAFF', actorName: null });
  });

  it('is null for a visit that is not cancelled', () => {
    expect(
      BookingCancellationDto.fromBooking(
        {
          status: BookingStatus.CONFIRMED,
          cancelledAt: null,
          cancelledBy: null,
          cancellationInitiator: null,
          cancellationReason: null,
        },
        [],
      ),
    ).toBeNull();
  });
});
