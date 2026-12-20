import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDefined, ValidateNested } from 'class-validator';
import { UpdateSmsEventNotificationDto } from './update-sms-event-notification.dto.js';

export class UpdateSmsEventNotificationsDto {
  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  selfBooked: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  selfRescheduled: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  requestConfirmed: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  staffCreated: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  staffRescheduled: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  staffCancelled: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  sessionStaffChanged: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  sessionCancelled: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  seriesEnrolled: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  seriesChanged: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  seriesEnded: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  seriesLeft: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  waitlistEnrolled: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  reviewRequest: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  certificateRedeemed: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  certificateExpiring: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  abonementExpiring: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  bonusEarned: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  bonusReferral: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  bonusExpiring: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  levelUp: UpdateSmsEventNotificationDto;

  @ApiProperty({ type: () => UpdateSmsEventNotificationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationDto)
  levelExpiring: UpdateSmsEventNotificationDto;
}
