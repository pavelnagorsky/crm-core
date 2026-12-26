import { ApiProperty } from '@nestjs/swagger';
import type {
  ClientQuestionAction,
  ClientQuestionCard,
} from '../../telegram/interfaces/client-question-card.interface.js';

const ACTIONS: ClientQuestionAction[] = [
  'reply',
  'writeMore',
  'takeOver',
  'release',
  'close',
  'mute',
  'unmute',
];

/** The words are ready: the bot only draws them. */
export class ClientQuestionCardDto implements ClientQuestionCard {
  @ApiProperty({ type: String, description: 'Of the conversation' })
  id: string;

  @ApiProperty({ enum: ['good', 'wait', 'bad', 'check'] })
  tone: ClientQuestionCard['tone'];

  @ApiProperty({ type: String, example: 'Клиент ждёт ответа' })
  title: string;

  @ApiProperty({ type: String, example: 'Анна' })
  subject: string;

  @ApiProperty({ type: [String], description: 'What the client wrote' })
  lines: string[];

  @ApiProperty({ type: [String] })
  notes: string[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'A short-lived address of a JPEG',
  })
  photoUrl: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The dialogue in the cabinet',
  })
  historyUrl: string | null;

  @ApiProperty({
    enum: ACTIONS,
    isArray: true,
    description: 'What this person may do now',
  })
  actions: ClientQuestionAction[];
}
