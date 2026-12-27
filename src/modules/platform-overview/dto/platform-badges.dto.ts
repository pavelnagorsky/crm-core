import { ApiProperty } from '@nestjs/swagger';

export class PlatformBadgesDto {
  @ApiProperty({ description: 'Payment requests that wait for the money' })
  pendingPayments: number;

  @ApiProperty()
  failedEmails: number;
}
