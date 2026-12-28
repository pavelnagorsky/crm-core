import { ApiProperty } from '@nestjs/swagger';
import { TelegramSupportBrandDto } from './telegram-support-brand.dto.js';

export class TelegramSupportPersonDto {
  @ApiProperty()
  name: string;

  @ApiProperty({ type: String, nullable: true })
  email: string | null;

  @ApiProperty({ type: [TelegramSupportBrandDto] })
  brands: TelegramSupportBrandDto[];
}
