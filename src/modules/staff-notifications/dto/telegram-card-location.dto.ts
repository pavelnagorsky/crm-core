import { ApiProperty } from '@nestjs/swagger';

export class TelegramCardLocationDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: String, example: 'Europe/Minsk' })
  timezone: string;

  @ApiProperty({ type: String, example: '2026-12-04' })
  today: string;
}
