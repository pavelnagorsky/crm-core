import { ApiProperty } from '@nestjs/swagger';

export class TelegramRecentBrandDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;
}
