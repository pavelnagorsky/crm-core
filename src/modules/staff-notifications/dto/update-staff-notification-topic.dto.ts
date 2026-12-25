import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { StaffNotificationTopic } from '@prisma/client';
import { IsBoolean, IsEnum, IsOptional, ValidateIf } from 'class-validator';

export class UpdateStaffNotificationTopicDto {
  @ApiProperty({
    enum: StaffNotificationTopic,
    enumName: 'StaffNotificationTopic',
  })
  @IsEnum(StaffNotificationTopic)
  topic: StaffNotificationTopic;

  @ApiProperty({ type: Boolean })
  @IsBoolean()
  inApp: boolean;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      'Ignored for a topic without email; null keeps the saved value',
  })
  @ValidateIf((_row, value) => value !== null)
  @IsBoolean()
  email: boolean | null;

  @ApiPropertyOptional({
    type: Boolean,
    nullable: true,
    description: 'Without it or with null the saved value stays',
  })
  @IsOptional()
  @IsBoolean()
  telegram?: boolean | null;
}
