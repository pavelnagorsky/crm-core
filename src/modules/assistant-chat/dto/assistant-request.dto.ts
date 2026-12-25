import { ApiProperty } from '@nestjs/swagger';
import { AssistantRequest } from '@prisma/client';
import { PressedChoice } from '../interfaces/pressed-choice.interface.js';
import { PressedChoiceDto } from './pressed-choice.dto.js';

export class AssistantRequestDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ description: 'Of the growing message; «stop» needs it' })
  draftId: number;

  @ApiProperty({
    type: PressedChoiceDto,
    nullable: true,
    description: 'Only for `choice`: the message it was pressed under',
  })
  pressed: PressedChoiceDto | null;

  static from(
    { id, draftId }: AssistantRequest,
    pressed: PressedChoice | null,
  ): AssistantRequestDto {
    return Object.assign(new AssistantRequestDto(), {
      id,
      draftId,
      pressed: pressed && PressedChoiceDto.from(pressed),
    });
  }
}
