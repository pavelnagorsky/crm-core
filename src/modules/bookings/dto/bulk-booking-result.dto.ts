import { ApiProperty } from '@nestjs/swagger';
import { BulkBookingResult } from '../interfaces/bulk-booking-result.interface.js';
import { BulkBookingSkipDto } from './bulk-booking-skip.dto.js';

export class BulkBookingResultDto implements BulkBookingResult {
  @ApiProperty({ type: [String], format: 'uuid' })
  done: string[];

  @ApiProperty({ type: [BulkBookingSkipDto] })
  skipped: BulkBookingSkipDto[];
}
