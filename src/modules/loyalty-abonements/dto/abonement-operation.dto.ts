import { ApiProperty } from '@nestjs/swagger';
import { AbonementOperationResult } from '../interfaces/abonement-operation-result.interface.js';
import { AbonementDto } from './abonement.dto.js';
import { ReleasedAbonementBookingDto } from './released-abonement-booking.dto.js';

/** The card after an operation, with the future bookings it took off the abonement. */
export class AbonementOperationDto extends AbonementDto {
  @ApiProperty({
    type: () => ReleasedAbonementBookingDto,
    isArray: true,
    description: 'Freeze: bookings on its days; transfer and «Вернуть»: all future ones; empty for the rest.',
  })
  releasedBookings: ReleasedAbonementBookingDto[];

  static fromResult(this: void, result: AbonementOperationResult): AbonementOperationDto {
    const dto = AbonementDto.fillDetail(new AbonementOperationDto(), result.view);
    dto.releasedBookings = result.releasedBookings.map((item) => ({
      bookingId: item.bookingId,
      startAt: item.startAt,
      serviceTitle: item.serviceTitle,
    }));
    return dto;
  }
}
