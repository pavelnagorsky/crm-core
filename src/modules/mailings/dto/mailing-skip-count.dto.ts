import { ApiProperty } from '@nestjs/swagger';
import { MailingSkipReason } from '@prisma/client';

export class MailingSkipCountDto {
  @ApiProperty({ enum: MailingSkipReason, enumName: 'MailingSkipReason' })
  reason: MailingSkipReason;

  @ApiProperty({ type: Number })
  count: number;
}
