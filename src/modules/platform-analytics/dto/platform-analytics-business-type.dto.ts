import { ApiProperty } from '@nestjs/swagger';
import { BusinessType } from '@prisma/client';

export class PlatformAnalyticsBusinessTypeDto {
  @ApiProperty({
    enum: BusinessType,
    enumName: 'BusinessType',
    nullable: true,
    description: 'Null: not named; its bucket is NO_DATA',
  })
  businessType: BusinessType | null;

  @ApiProperty()
  total: number;

  @ApiProperty()
  working: number;

  @ApiProperty()
  paying: number;

  @ApiProperty({ description: 'New bookings in the period' })
  bookings: number;
}
