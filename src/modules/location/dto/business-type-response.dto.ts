import { ApiProperty } from '@nestjs/swagger';
import { BusinessType, LocationFeature } from '@prisma/client';
import { BusinessTypeEntry } from '../interfaces/business-type-entry.interface.js';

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

  static fromEntry(entry: BusinessTypeEntry): BusinessTypeResponseDto {
    return Object.assign(new BusinessTypeResponseDto(), {
      code: entry.code,
      label: entry.label,
      features: [...entry.features],
    });
  }
}
