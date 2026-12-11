import { ApiProperty } from '@nestjs/swagger';
import { IdResponseDto } from '../../../shared/dto/id-response.dto.js';

/** `id` is the booking id. */
export class BookingVersionResponseDto extends IdResponseDto {
  @ApiProperty({
    type: Number,
    description: 'Version of the booking after this change; the next change sends it as expectedVersion',
  })
  version: number;
}
