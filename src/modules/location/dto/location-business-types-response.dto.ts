import { ApiProperty } from '@nestjs/swagger';
import { PersonTermOptionDto } from '../terms/dto/person-term-option.dto.js';
import { ResourceTermOptionDto } from '../terms/dto/resource-term-option.dto.js';
import { BusinessTypeResponseDto } from './business-type-response.dto.js';

export class LocationBusinessTypesResponseDto {
  @ApiProperty({
    type: () => BusinessTypeResponseDto,
    isArray: true,
    description: 'In the order of the location form; static data',
  })
  businessTypes: BusinessTypeResponseDto[];

  @ApiProperty({
    type: () => PersonTermOptionDto,
    isArray: true,
    description: 'Words for people the location form offers; static data',
  })
  personTerms: PersonTermOptionDto[];

  @ApiProperty({
    type: () => ResourceTermOptionDto,
    isArray: true,
    description: 'Words for resources the location form offers; static data',
  })
  resourceTerms: ResourceTermOptionDto[];
}
