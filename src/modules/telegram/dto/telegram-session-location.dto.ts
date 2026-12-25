import { ApiProperty } from '@nestjs/swagger';
import { TelegramLocationRightsDto } from './telegram-location-rights.dto.js';

export class TelegramSessionLocationDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty({ example: 'Europe/Minsk' })
  timezone: string;

  @ApiProperty({ format: 'date', example: '2026-12-05' })
  today: string;

  @ApiProperty({ type: () => TelegramLocationRightsDto })
  can: TelegramLocationRightsDto;

  @ApiProperty({
    description: 'Calendar of the location in the cabinet, without a query',
  })
  calendarUrl: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: "The person's active staff card here",
  })
  staffId: string | null;
}
