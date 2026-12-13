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

  @ApiProperty({
    type: () => SmsEventNotificationDto,
    description: 'Bonuses for a purchase or the first visit; off by default (SMS cost money)',
  })
  bonusEarned: SmsEventNotificationDto;

  @ApiProperty({
    type: () => SmsEventNotificationDto,
    description: 'The referrer got bonuses for the first visit of a new client; off by default',
  })
  bonusReferral: SmsEventNotificationDto;

  @ApiProperty({
    type: () => SmsEventNotificationDto,
    description: 'Bonuses burn in 14 days without visits; off by default',
  })
  bonusExpiring: SmsEventNotificationDto;

  @ApiProperty({
    type: () => SmsEventNotificationDto,
    description: 'The client reached a higher level; off by default',
  })
  levelUp: SmsEventNotificationDto;

  @ApiProperty({
    type: () => SmsEventNotificationDto,
    description: 'The level is reviewed in 14 days and the client still has to buy to keep it; off by default',
  })
  levelExpiring: SmsEventNotificationDto;
}
