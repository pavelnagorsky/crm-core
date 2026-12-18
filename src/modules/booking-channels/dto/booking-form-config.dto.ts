import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsString,
  MaxLength,
  Validate,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { BookingPalette } from '../enums/booking-palette.enum.js';
import { BookingFormPaletteConstraint } from '../decorators/booking-form-palette.constraint.js';
import { Trim } from '../decorators/trim.decorator.js';
import { BookingPaletteTokensDto } from './booking-palette-tokens.dto.js';

export class BookingFormConfigDto {
  @ApiProperty({ enum: BookingPalette, enumName: 'BookingPalette' })
  @Validate(BookingFormPaletteConstraint)
  @IsEnum(BookingPalette)
  paletteId: BookingPalette;

  @ApiProperty({ type: () => BookingPaletteTokensDto, nullable: true })
  @ValidateIf((dto: BookingFormConfigDto) => dto.customPalette != null)
  @ValidateNested()
  @Type(() => BookingPaletteTokensDto)
  customPalette: BookingPaletteTokensDto | null;

  @ApiProperty({ type: String, minLength: 1, maxLength: 80 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  headline: string;

  @ApiProperty({ type: String, maxLength: 120 })
  @Trim()
  @IsString()
  @MaxLength(120)
  caption: string;

  @ApiProperty({ type: Boolean })
  @IsBoolean()
  showStaff: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'The guest picks a resource of a service of resources (docs/resources-rental-tech.md, 8.5); false - any free one. People services keep showStaff',
  })
  @IsBoolean()
  showResources: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'Changing widget branding requires booking-channel write permission, verified by the server.',
  })
  @IsBoolean()
  showBranding: boolean;
}
