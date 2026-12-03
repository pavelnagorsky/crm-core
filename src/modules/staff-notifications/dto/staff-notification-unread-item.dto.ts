import { ApiProperty } from '@nestjs/swagger';

export class StaffNotificationUnreadItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({ type: Number, minimum: 1 })
  count: number;
}
