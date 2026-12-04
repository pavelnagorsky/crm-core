import { ApiProperty } from '@nestjs/swagger';

export class StaffNotificationUnreadItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({
    type: Number,
    minimum: 0,
    description:
      'Unread of the location only: the dot on the location switcher',
  })
  count: number;

  @ApiProperty({
    type: Number,
    minimum: 1,
    description:
      'With unread of the whole brand (rows without a location): the bell of the location',
  })
  total: number;
}
