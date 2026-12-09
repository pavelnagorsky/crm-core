import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { IsOptionalPrice } from '../../../shared/decorators/is-price.decorator.js';

export class StaffServiceSetupItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  serviceId: string;

  @IsOptionalPrice(
    'Personal price. Absent keeps it, null resets it. Sending the field needs pricing:write.',
  )
  personalPrice?: string | null;
}
