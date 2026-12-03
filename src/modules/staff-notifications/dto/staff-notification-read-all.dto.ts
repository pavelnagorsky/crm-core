import { ApiProperty } from '@nestjs/swagger';
import { IsISO8601 } from 'class-validator';

export class StaffNotificationReadAllDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    description:
      '`deliveredAt` of the newest notification the user saw; later ones stay unread',
  })
  @IsISO8601({ strict: true })
  before: string;
}
