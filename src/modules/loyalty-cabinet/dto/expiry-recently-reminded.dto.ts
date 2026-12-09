import { ApiProperty } from '@nestjs/swagger';

export class ExpiryRecentlyRemindedDto {
  @ApiProperty({ type: String, format: 'uuid' })
  accountId: string;

  @ApiProperty({ type: String, nullable: true })
  clientName: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  remindedAt: string;
}
