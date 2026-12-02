import { ApiProperty } from '@nestjs/swagger';
import { SmsEventNotificationDto } from './sms-event-notification.dto.js';

export class SmsEventNotificationsDto {
  @ApiProperty({ type: () => SmsEventNotificationDto })
  selfBooked: SmsEventNotificationDto;

  @ApiProperty({ type: () => SmsEventNotificationDto })
  selfRescheduled: SmsEventNotificationDto;

  @ApiProperty({ type: () => SmsEventNotificationDto })
  requestConfirmed: SmsEventNotificationDto;

  @ApiProperty({ type: () => SmsEventNotificationDto })
  staffCreated: SmsEventNotificationDto;

  @ApiProperty({ type: () => SmsEventNotificationDto })
  staffRescheduled: SmsEventNotificationDto;

  @ApiProperty({ type: () => SmsEventNotificationDto })
  staffCancelled: SmsEventNotificationDto;

  @ApiProperty({
    type: () => SmsEventNotificationDto,
    description:
      'Review request after a completed visit; inactive while reviewsEnabled is false',
  })
  reviewRequest: SmsEventNotificationDto;
}
