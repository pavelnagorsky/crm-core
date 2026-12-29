import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class TeamBotBrandDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  brandId: string;
}
