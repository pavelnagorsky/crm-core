import { ApiProperty } from '@nestjs/swagger';
import { BookingVisibility } from '@prisma/client';
import { FileResponseDto } from '../../../shared/dto/file-response.dto.js';
import { LocationPublicProfile } from '../interfaces/location-public-profile.interface.js';
import { businessTypeEntry } from '../rules/business-type.rules.js';
import { LocationTermsDto } from '../terms/dto/location-terms.dto.js';
import { locationTerms } from '../terms/rules/location-terms.rules.js';
import { LocationPublicHoursDto } from '../hours/dto/location-public-hours.dto.js';

export class LocationPublicResponseDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ type: String })
  brandId: string;

  @ApiProperty({ type: String })
  brandName: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Guest-facing name of the place (e.g. "Massage room"); null: not shown',
  })
  venueLabel: string | null;

  @ApiProperty({
    type: () => LocationTermsDto,
    description: 'Words for people and resources in booking texts',
  })
  terms: LocationTermsDto;

  @ApiProperty({ type: String, description: 'schema.org type of the place' })
  schemaOrgType: string;

  @ApiProperty({ type: String })
  countryCode: string;

  @ApiProperty({ type: String, nullable: true })
  city: string | null;

  @ApiProperty({ type: String, nullable: true })
  addressLine: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone: string | null;

  @ApiProperty({ type: String, nullable: true })
  instagram: string | null;

  @ApiProperty({ type: String, nullable: true })
  telegram: string | null;

  @ApiProperty({ type: String, nullable: true })
  whatsapp: string | null;

  @ApiProperty({ type: String, nullable: true })
  website: string | null;

  @ApiProperty({ type: Number, nullable: true })
  latitude: number | null;

  @ApiProperty({ type: Number, nullable: true })
  longitude: number | null;

  @ApiProperty({ type: () => FileResponseDto, nullable: true })
  logo: FileResponseDto | null;

  @ApiProperty({ type: String })
  timezone: string;

  @ApiProperty({ type: String })
  currency: string;

  @ApiProperty({ enum: BookingVisibility })
  bookingVisibility: BookingVisibility;

  @ApiProperty({
    type: Boolean,
    description: 'Guests may move and cancel the booking online',
  })
  clientChangesEnabled: boolean;

  @ApiProperty({
    type: Number,
    description:
      'Minutes before the visit when guest changes close; 0: until the visit starts',
  })
  clientChangeNoticeMinutes: number;

  @ApiProperty({
    type: () => LocationPublicHoursDto,
    description: 'Hours of the location: the week and special hours of the booking window',
  })
  hours: LocationPublicHoursDto;

  static fromEntity(
    location: LocationPublicProfile,
  ): LocationPublicResponseDto {
    const dto = new LocationPublicResponseDto();
    dto.id = location.id;
    dto.brandId = location.brandId;
    dto.brandName = location.brand.name;
    dto.name = location.name;
    const businessType = businessTypeEntry(location.businessType);
    dto.venueLabel = businessType?.venueLabel ?? null;
    dto.schemaOrgType = businessType?.schemaOrgType ?? 'LocalBusiness';
    dto.terms = LocationTermsDto.from(locationTerms(location));
    dto.countryCode = location.countryCode;
    dto.city = location.city;
    dto.addressLine = location.addressLine;
    dto.phone = location.phone;
    dto.instagram = location.instagram;
    dto.telegram = location.telegram;
    dto.whatsapp = location.whatsapp;
    dto.website = location.website;
    dto.latitude = location.latitude?.toNumber() ?? null;
    dto.longitude = location.longitude?.toNumber() ?? null;
    dto.logo = location.brand.logoFile
      ? FileResponseDto.fromEntity(location.brand.logoFile)
      : null;
    dto.timezone = location.timezone;
    dto.currency = location.currency;
    dto.bookingVisibility = location.bookingVisibility;
    dto.clientChangesEnabled = location.clientChangesEnabled;
    dto.clientChangeNoticeMinutes = location.clientChangeNoticeMinutes;
    dto.hours = LocationPublicHoursDto.from(location.hours);
    return dto;
  }
}
