import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';
import { ToArray } from '../../../shared/transforms/to-array.transform.js';
import { ABONEMENT_MAX_SERVICES } from '../constants/loyalty.constants.js';

export class AbonementServiceMatchesRequestDto {
  @ApiProperty({ type: String, format: 'uuid', isArray: true })
  @ToArray()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(ABONEMENT_MAX_SERVICES)
  @IsUUID('all', { each: true })
  serviceIds: string[];

  @ApiProperty({
    type: String,
    format: 'uuid',
    description: 'The location being added.',
  })
  @IsUUID()
  locationId: string;
}
