import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class ChooseTelegramBrandDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  brandId: string;
}
