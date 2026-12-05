import { ApiProperty } from '@nestjs/swagger';
import { ReleasedAbonementBookingDto } from './released-abonement-booking.dto.js';

/** A future booking an operation would take off the abonement. */
export class AbonementReleasePreviewBookingDto extends ReleasedAbonementBookingDto {
  @ApiProperty({ type: String })
  staffName: string;
}
