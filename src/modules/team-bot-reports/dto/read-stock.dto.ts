import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class ReadStockDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  locationId: string;
}
