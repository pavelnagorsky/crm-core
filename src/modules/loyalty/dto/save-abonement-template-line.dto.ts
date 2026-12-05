import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ABONEMENT_MAX_SERVICES,
  ABONEMENT_MAX_VISITS,
} from '../constants/loyalty.constants.js';
import { AbonementTemplateLineInput } from '../interfaces/abonement-template-line-input.interface.js';

export class SaveAbonementTemplateLineDto implements AbonementTemplateLineInput {
  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
    description:
      'An existing line of this template: sold counters keep their link. SHARED without an id keeps the existing line.',
  })
  @IsOptional()
  @IsUUID()
  id?: string | null;

  @ApiProperty({
    type: String,
    maxLength: 100,
    description:
      'PER_SERVICE: 1-100 characters. SHARED: ignored, the line takes the template name.',
  })
  @IsString()
  @MaxLength(100)
  title: string;

  @ApiProperty({
    type: Number,
    required: false,
    nullable: true,
    minimum: 1,
    maximum: ABONEMENT_MAX_VISITS,
    description: 'PER_SERVICE: required, 1-200. SHARED: ignored.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(ABONEMENT_MAX_VISITS)
  visits?: number | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    isArray: true,
    description:
      'Services of the brand; one the line did not have yet must be ACTIVE. A service goes in one line only.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(ABONEMENT_MAX_SERVICES)
  @IsUUID('all', { each: true })
  serviceIds: string[];
}
