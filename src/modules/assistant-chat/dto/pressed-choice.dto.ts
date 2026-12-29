import { ApiProperty } from '@nestjs/swagger';
import { PressedChoice } from '../interfaces/pressed-choice.interface.js';
import { AnswerLinkDto } from './answer-link.dto.js';
import { AnswerRecordDto } from './answer-record.dto.js';
import { ReadyTextDto } from './ready-text.dto.js';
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

  @ApiProperty({ type: String, format: 'uuid' })
  brand: string;

  @ApiProperty({
    type: () => [AnswerRecordDto],
    description: 'Bookings and clients the answer names',
  })
  records: AnswerRecordDto[];

  @ApiProperty({
    type: () => ReadyTextDto,
    nullable: true,
    description: 'The message for a client, not a part of `answer`',
  })
  copy: ReadyTextDto | null;

  @ApiProperty({ type: () => AnswerLinkDto, nullable: true })
  link: AnswerLinkDto | null;

  static from({ action, ...choice }: PressedChoice): PressedChoiceDto {
    return Object.assign(new PressedChoiceDto(), {
      ...choice,
      action: action && AssistantActionDto.from(action),
    });
  }
}
