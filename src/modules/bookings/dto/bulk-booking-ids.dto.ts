import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsUUID,
} from 'class-validator';
import { BULK_BOOKINGS_MAX } from '../constants/bulk-bookings.constants.js';

export class BulkBookingIdsDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    minItems: 1,
    maxItems: BULK_BOOKINGS_MAX,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BULK_BOOKINGS_MAX)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  bookingIds: string[];
}
