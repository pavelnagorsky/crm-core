import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { IsOptionalPhone } from '../../../shared/decorators/is-phone.decorator.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';

/** Null empties a field, a missing one stays as it is. */
export class UpdatePlatformBusinessProfileDto {
  @ApiProperty({
    type: Boolean,
    required: false,
    description: 'A test business is left out of every number',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  isTest?: boolean;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    maxLength: 200,
  })
  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(200)
  heardFrom?: string | null;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    maxLength: 200,
  })
  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(200)
  contactName?: string | null;

  @IsOptionalPhone()
  contactPhone?: string | null;
}
