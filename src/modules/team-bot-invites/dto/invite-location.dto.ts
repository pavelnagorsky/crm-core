import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class InviteLocationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  locationId: string;
}
