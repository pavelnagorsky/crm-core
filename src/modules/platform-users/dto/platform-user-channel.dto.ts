import { ApiProperty } from '@nestjs/swagger';

export class PlatformUserChannelDto {
  @ApiProperty()
  connected: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastUsedAt: Date | null;
}
