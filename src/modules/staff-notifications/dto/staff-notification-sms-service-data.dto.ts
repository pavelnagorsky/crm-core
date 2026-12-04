import { ApiProperty } from '@nestjs/swagger';
import { SmsProviderKind, StaffNotificationKind } from '@prisma/client';
import { SmsServiceError } from '../../../shared/sms/enums/sms-service-error.enum.js';

/** SMS_SERVICE_FAILED: the SMS service of the location refuses every message. */
export class StaffNotificationSmsServiceDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.SMS_SERVICE_FAILED] })
  kind: typeof StaffNotificationKind.SMS_SERVICE_FAILED;

  @ApiProperty({ enum: SmsProviderKind, enumName: 'SmsProviderKind' })
  smsProvider: SmsProviderKind;

  @ApiProperty({
    enum: SmsServiceError,
    enumName: 'SmsServiceError',
    description: 'Why the service refuses every message',
  })
  smsError: SmsServiceError;
}
