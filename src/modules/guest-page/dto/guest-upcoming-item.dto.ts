import { ApiProperty } from '@nestjs/swagger';
import { GuestVisitItemDto } from './guest-visit-item.dto.js';

export class GuestUpcomingItemDto extends GuestVisitItemDto {
  @ApiProperty({
    type: Boolean,
    description: 'Paid with a visit of an abonement: its part of total is 0',
  })
  byAbonement: boolean;
}
