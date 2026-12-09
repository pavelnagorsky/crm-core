import { ApiProperty } from '@nestjs/swagger';
import { RemindExpirySkippedDto } from './remind-expiry-skipped.dto.js';

export class RemindExpiryResponseDto {
  @ApiProperty({ type: [String], description: 'Accounts whose client will get the message.' })
  done: string[];

  @ApiProperty({ type: [RemindExpirySkippedDto] })
  skipped: RemindExpirySkippedDto[];
}
