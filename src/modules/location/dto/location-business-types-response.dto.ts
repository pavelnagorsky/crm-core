import { ApiProperty } from '@nestjs/swagger';
import { BusinessTypeResponseDto } from './business-type-response.dto.js';

export class LocationBusinessTypesResponseDto {
  @ApiProperty({
    type: () => BusinessTypeResponseDto,
    isArray: true,
    description: 'In the order of the location form; static data',
  })
  businessTypes: BusinessTypeResponseDto[];
}
