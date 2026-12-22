import { ApiProperty } from '@nestjs/swagger';
import { ConsentBrandOption } from '../interfaces/consent-brand-option.interface.js';
import { ConsentLocationOptionDto } from './consent-location-option.dto.js';

export class ConsentBrandOptionDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty({
    type: () => ConsentLocationOptionDto,
    isArray: true,
    description:
      'Locations where the person may connect an AI agent (ai.connection write)',
  })
  locations: ConsentLocationOptionDto[];

  @ApiProperty({
    description:
      'The brand has active locations outside `locations`: the client base is shared with them',
  })
  hasOtherLocations: boolean;

  static from(option: ConsentBrandOption): ConsentBrandOptionDto {
    const dto = new ConsentBrandOptionDto();
    dto.id = option.id;
    dto.name = option.name;
    dto.locations = option.locations.map(ConsentLocationOptionDto.from);
    dto.hasOtherLocations = option.hasOtherLocations;
    return dto;
  }
}
