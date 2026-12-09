import { ApiProperty } from '@nestjs/swagger';

export class LocationSetupDto {
  @ApiProperty({ type: Number })
  servicesCount: number;

  @ApiProperty({ type: Number })
  categoriesCount: number;

  @ApiProperty({ type: Number })
  staffCount: number;

  @ApiProperty({ type: Boolean })
  hasSchedule: boolean;

  @ApiProperty({ type: Boolean })
  bookingPagePublished: boolean;

  @ApiProperty({ type: Boolean, nullable: true })
  smsConnected: boolean | null;

  @ApiProperty({ type: Boolean })
  clientsImported: boolean;

  @ApiProperty({ type: Boolean })
  complete: boolean;
}
