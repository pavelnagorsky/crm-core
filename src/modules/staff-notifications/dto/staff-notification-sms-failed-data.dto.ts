import { ApiProperty } from '@nestjs/swagger';
import { SmsMessageKind, StaffNotificationKind } from '@prisma/client';

/** SMS_FAILED: an SMS to a client about the booking was not delivered. */
export class StaffNotificationSmsFailedDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.SMS_FAILED] })
  kind: typeof StaffNotificationKind.SMS_FAILED;

  @ApiProperty({ enum: SmsMessageKind, enumName: 'SmsMessageKind' })
  smsKind: SmsMessageKind;

  @ApiProperty({ type: String, nullable: true, example: 'Anna K.' })
  clientName: string | null;

  @ApiProperty({ type: String, nullable: true })
  serviceTitle: string | null;

  @ApiProperty({ type: String, nullable: true })
  staffName: string | null;

  @ApiProperty({ type: String, nullable: true })
  resourceName: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt: string;

  @ApiProperty({ type: String, format: 'date-time' })
  endAt: string;
}
