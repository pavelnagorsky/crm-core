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

  @ApiProperty({
    type: () => SmsEventNotificationDto,
    description:
      'Payment with a certificate, to the client of the certificate; off by default (SMS cost money)',
  })
  certificateRedeemed: SmsEventNotificationDto;

  @ApiProperty({
    type: () => SmsEventNotificationDto,
    description:
      'The certificate expires in 14 days, to the client of the certificate; off by default',
  })
  certificateExpiring: SmsEventNotificationDto;

  @ApiProperty({
    type: () => SmsEventNotificationDto,
    description:
      'The abonement expires in 14 days with visits left, to the client of the abonement; off by default',
  })
  abonementExpiring: SmsEventNotificationDto;
}
