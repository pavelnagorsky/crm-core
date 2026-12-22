import { ApiProperty } from '@nestjs/swagger';
import { AiSection } from '../../assistant-tools/enums/ai-section.enum.js';
import { ConsentLocationOption } from '../interfaces/consent-location-option.interface.js';

export class ConsentLocationOptionDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty({
    enum: AiSection,
    enumName: 'AiSection',
    isArray: true,
    description: 'What an agent would see here, in screen order',
  })
  sections: AiSection[];

  @ApiProperty({
    description: '«Смотреть и вести записи» is possible in this location',
  })
  canManageBookings: boolean;

  static from(option: ConsentLocationOption): ConsentLocationOptionDto {
    const dto = new ConsentLocationOptionDto();
    dto.id = option.id;
    dto.name = option.name;
    dto.sections = option.sections;
    dto.canManageBookings = option.canManageBookings;
    return dto;
  }
}
