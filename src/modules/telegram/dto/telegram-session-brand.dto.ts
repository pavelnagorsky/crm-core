import { ApiProperty } from '@nestjs/swagger';
import { BrandClosedReason } from '../../billing/enums/brand-closed-reason.enum.js';

export class TelegramSessionBrandDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  owner: boolean;

  @ApiProperty({
    enum: BrandClosedReason,
    enumName: 'BrandClosedReason',
    nullable: true,
    description: 'Null: the business works',
  })
  closed: BrandClosedReason | null;

  @ApiProperty({ description: 'Where this business is paid for, absolute' })
  billingUrl: string;
}
