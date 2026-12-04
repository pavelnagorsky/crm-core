import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationKind } from '@prisma/client';

/** SMS_BALANCE_LOW: the SMS balance of the location lasts fewer than 7 days. */
export class StaffNotificationSmsBalanceDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.SMS_BALANCE_LOW] })
  kind: typeof StaffNotificationKind.SMS_BALANCE_LOW;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 210,
    description: 'Messages left, when the service counts them',
  })
  smsLeft: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '12.50',
    description: 'Money left, when the service reports it',
  })
  moneyLeft: string | null;

  @ApiProperty({
    type: Number,
    example: 5,
    description: 'Whole days left at the average use, at least 0',
  })
  daysLeft: number;
}
