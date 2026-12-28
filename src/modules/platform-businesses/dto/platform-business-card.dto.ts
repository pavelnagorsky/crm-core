import { ApiProperty } from '@nestjs/swagger';
import { BookingVisibility, PlatformLeaveReason } from '@prisma/client';
import { PlatformBusinessCard } from '../interfaces/platform-business-card.interface.js';
import { PlatformFeatureUseDto } from './platform-feature-use.dto.js';
import { PlatformBusinessLocationDto } from './platform-business-location.dto.js';
import { PlatformBusinessDto } from './platform-business.dto.js';

export class PlatformBusinessCardDto extends PlatformBusinessDto {
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  stageSince: Date | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Shown as a date',
  })
  launchedAt: Date | null;

  @ApiProperty({ type: String, nullable: true, description: 'Our words' })
  heardFrom: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The contact written down by the administrator',
  })
  contactName: string | null;

  @ApiProperty({ type: String, nullable: true })
  contactPhone: string | null;

  @ApiProperty({
    enum: PlatformLeaveReason,
    enumName: 'PlatformLeaveReason',
    nullable: true,
  })
  notRenewReason: PlatformLeaveReason | null;

  @ApiProperty({ type: String, nullable: true })
  notRenewNote: string | null;

  @ApiProperty({ type: () => PlatformBusinessLocationDto, isArray: true })
  locations: PlatformBusinessLocationDto[];

  @ApiProperty({ description: 'Rooms and devices with bookings' })
  devicesCount: number;

  @ApiProperty({
    type: () => PlatformFeatureUseDto,
    isArray: true,
    description: 'Used in the last 30 days',
  })
  features: PlatformFeatureUseDto[];

  @ApiProperty({
    description: 'New bookings of the 30 days before the last 30',
  })
  previousBookings30: number;

  static fromCard({
    row,
    features,
    previousBookings30,
    steps,
  }: PlatformBusinessCard): PlatformBusinessCardDto {
    const { activity, profile } = row;
    return Object.assign(new PlatformBusinessCardDto(), {
      ...PlatformBusinessDto.fields(row),
      stageSince: activity?.stageSince ?? null,
      launchedAt: activity?.launchedAt ?? null,
      heardFrom: profile?.heardFrom ?? null,
      contactName: profile?.contactName ?? null,
      contactPhone: profile?.contactPhone ?? null,
      notRenewReason: profile?.notRenewReason ?? null,
      notRenewNote: profile?.notRenewNote ?? null,
      locations: row.locations.map((location) => ({
        id: location.id,
        name: location.name,
        businessType: location.businessType,
        city: location.city,
        addressLine: location.addressLine,
        isBookingOpen: location.bookingVisibility !== BookingVisibility.PRIVATE,
        steps: steps.get(location.id) ?? null,
      })),
      devicesCount: row.staff.devices,
      features,
      previousBookings30,
    });
  }
}
