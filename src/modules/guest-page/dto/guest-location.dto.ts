import { ApiProperty } from '@nestjs/swagger';
import { Location } from '@prisma/client';

/** A location the answer mentions. */
export class GuestLocationDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: String, nullable: true })
  city: string | null;

  @ApiProperty({ type: String, nullable: true })
  addressLine: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone: string | null;

  @ApiProperty({ type: String, example: 'Europe/Minsk' })
  timezone: string;

  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;

  @ApiProperty({ type: Number, nullable: true })
  latitude: number | null;

  @ApiProperty({ type: Number, nullable: true })
  longitude: number | null;

  static fromEntity(location: Location): GuestLocationDto {
    return {
      id: location.id,
      name: location.name,
      city: location.city,
      addressLine: location.addressLine,
      phone: location.phone,
      timezone: location.timezone,
      currency: location.currency,
      latitude: location.latitude?.toNumber() ?? null,
      longitude: location.longitude?.toNumber() ?? null,
    };
  }
}
