import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationKind, SubscriptionNoticeKind } from '@prisma/client';

/** SUBSCRIPTION_NOTICE: a subscription reminder of the brand. */
export class StaffNotificationSubscriptionDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.SUBSCRIPTION_NOTICE] })
  kind: typeof StaffNotificationKind.SUBSCRIPTION_NOTICE;

  @ApiProperty({
    enum: SubscriptionNoticeKind,
    enumName: 'SubscriptionNoticeKind',
  })
  notice: SubscriptionNoticeKind;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'End of the trial or the paid period, or when access ends',
  })
  endsAt: string | null;
}
