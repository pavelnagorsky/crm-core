import { ApiProperty } from '@nestjs/swagger';
import { PressedChoice } from '../interfaces/pressed-choice.interface.js';
import { AssistantActionDto } from './assistant-action.dto.js';

export class PressedChoiceDto {
  @ApiProperty({ type: String })
  chosen: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The answer with the buttons; null when it offered an action',
  })
  answer: string | null;

  @ApiProperty({
    type: AssistantActionDto,
    nullable: true,
    description: 'The offered action as it is now: dropped by the choice',
  })
  action: AssistantActionDto | null;

  static from({ chosen, answer, action }: PressedChoice): PressedChoiceDto {
    return Object.assign(new PressedChoiceDto(), {
      chosen,
      answer,
      action: action && AssistantActionDto.from(action),
    });
  }
}
