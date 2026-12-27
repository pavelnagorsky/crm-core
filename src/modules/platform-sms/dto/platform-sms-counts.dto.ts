import { ApiProperty } from '@nestjs/swagger';
import { PlatformSmsCounts } from '../interfaces/platform-sms-counts.interface.js';

export class PlatformSmsCountsDto implements PlatformSmsCounts {
  @ApiProperty({ description: 'With the queued ones' })
  all: number;

  @ApiProperty()
  sent: number;

  @ApiProperty()
  failed: number;
}
