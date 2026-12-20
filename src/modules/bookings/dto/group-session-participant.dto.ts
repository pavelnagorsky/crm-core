import { ApiProperty } from '@nestjs/swagger';
import { GroupSessionParticipant } from '../interfaces/group-session-participant.interface.js';
import { BookingPaymentDto } from './booking-payment.dto.js';
import { BookingResponseDto } from './booking-response.dto.js';

/** A booking in a group session: the ordinary booking with its payment. */
export class GroupSessionParticipantDto extends BookingResponseDto {
  @ApiProperty({ type: () => BookingPaymentDto })
  payment: BookingPaymentDto;

  @ApiProperty({
    type: Boolean,
    description: '«Постоянно»: booked for every session of the series',
  })
  permanent: boolean;

  @ApiProperty({
    type: Boolean,
    description: '«из листа ожидания»: booked from the waitlist of the session',
  })
  fromWaitlist: boolean;

  static fromParticipant(
    participant: GroupSessionParticipant,
  ): GroupSessionParticipantDto {
    return Object.assign(new GroupSessionParticipantDto(), {
      ...BookingResponseDto.fromEntity(participant.booking, null),
      payment: BookingPaymentDto.fromSummary(participant.payment),
      permanent: participant.permanent,
      fromWaitlist: participant.booking.fromWaitlist,
    });
  }
}
