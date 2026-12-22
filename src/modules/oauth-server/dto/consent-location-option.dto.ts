import { ApiProperty } from '@nestjs/swagger';
import { AiAction } from '../../assistant-tools/enums/ai-action.enum.js';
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
    enum: AiAction,
    enumName: 'AiAction',
    isArray: true,
    description:
      'What an agent with «Смотреть и вести записи» would change here, in screen order. Empty: that level gives nothing here',
  })
  actions: AiAction[];

  static from(option: ConsentLocationOption): ConsentLocationOptionDto {
    const dto = new ConsentLocationOptionDto();
    dto.id = option.id;
    dto.name = option.name;
    dto.sections = option.sections;
    dto.actions = option.actions;
    return dto;
  }
}
