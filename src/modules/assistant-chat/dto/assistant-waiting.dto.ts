import { ApiProperty } from '@nestjs/swagger';
import { AssistantWaitingKind } from '../enums/assistant-waiting-kind.enum.js';
import { AssistantWaiting } from '../interfaces/assistant-waiting.interface.js';

export class AssistantWaitingDto {
  @ApiProperty({
    enum: AssistantWaitingKind,
    enumName: 'AssistantWaitingKind',
    nullable: true,
    description:
      'PRESS - an offered action waits for a press; WORDS - the AI asked something; ANSWERING - it is still answering and takes no words; null - nothing in the last 10 minutes',
  })
  kind: AssistantWaitingKind | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'The business the last answer is about',
  })
  brandId: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  actionId: string | null;

  @ApiProperty({
    description:
      'The person opened a screen of the bot after it: only «нет» and «отмена» are said to the AI',
  })
  openedSince: boolean;

  static from(waiting: AssistantWaiting | null): AssistantWaitingDto {
    return Object.assign(new AssistantWaitingDto(), {
      kind: waiting?.kind ?? null,
      brandId: waiting?.brandId ?? null,
      actionId: waiting?.actionId ?? null,
      openedSince: waiting?.openedSince ?? false,
    });
  }
}
