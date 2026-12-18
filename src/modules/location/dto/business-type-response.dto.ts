import { ApiProperty } from '@nestjs/swagger';
import { BusinessType, LocationFeature, PersonTerm, ResourceTerm } from '@prisma/client';
import { HoursDayDto } from '../hours/dto/hours-day.dto.js';
import { BusinessTypeEntry } from '../interfaces/business-type-entry.interface.js';
import { TYPICAL_HOURS } from '../starter-catalog/constants/typical-hours.constants.js';

export class BusinessTypeResponseDto {
  @ApiProperty({ enum: BusinessType, enumName: 'BusinessType' })
  code: BusinessType;

  @ApiProperty({ type: String })
  label: string;

  @ApiProperty({
    enum: LocationFeature,
    enumName: 'LocationFeature',
    isArray: true,
    description: 'Feature preset of a location of this type',
  })
  features: LocationFeature[];

  @ApiProperty({ enum: PersonTerm, enumName: 'PersonTerm', description: 'Default word for people' })
  personTerm: PersonTerm;

  @ApiProperty({ enum: ResourceTerm, enumName: 'ResourceTerm', description: 'Default word for resources' })
  resourceTerm: ResourceTerm;

  @ApiProperty({
    type: () => HoursDayDto,
    isArray: true,
    description: 'Hours the launch step offers for a location of this type; empty - none',
  })
  typicalHours: HoursDayDto[];

  static fromEntry(entry: BusinessTypeEntry): BusinessTypeResponseDto {
    return Object.assign(new BusinessTypeResponseDto(), {
      code: entry.code,
      label: entry.label,
      features: [...entry.features],
      personTerm: entry.terms.person,
      resourceTerm: entry.terms.resource,
      typicalHours: (TYPICAL_HOURS[entry.code] ?? []).map((day) => HoursDayDto.from(day)),
    });
  }
}
