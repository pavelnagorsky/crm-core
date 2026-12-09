import { ApiProperty } from '@nestjs/swagger';

export class RemindExpirySkippedDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({
    type: String,
    example: 'LOYALTY_REMINDER_NO_PHONE',
    description:
      'LOYALTY_REMINDER_NO_PHONE, LOYALTY_REMINDER_NOT_ACTIVE (not active, nothing left, or not of this brand) or LOYALTY_REMINDER_FAILED.',
  })
  reason: string;
}
