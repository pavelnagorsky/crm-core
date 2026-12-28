import { ApiProperty } from '@nestjs/swagger';
import { BusinessRole } from '@prisma/client';
import { SubscriptionState } from '../../billing/enums/subscription-state.enum.js';

export class TelegramSupportBrandDto {
  @ApiProperty()
  name: string;

  @ApiProperty({ enum: BusinessRole, enumName: 'BusinessRole' })
  role: BusinessRole;

  @ApiProperty({ type: String, nullable: true })
  planName: string | null;

  @ApiProperty({ enum: SubscriptionState, enumName: 'SubscriptionState' })
  state: SubscriptionState;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'The last day with access, inclusive',
  })
  lastAccessDate: string | null;

  @ApiProperty({ description: 'The business in the admin panel, absolute' })
  adminUrl: string;
}
