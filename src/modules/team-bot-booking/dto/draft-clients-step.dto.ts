import { ApiProperty } from '@nestjs/swagger';
import { FoundClientDto } from '../../team-bot/dto/found-client.dto.js';
import { ClientAnswer } from '../enums/client-answer.enum.js';
import { DraftUnfinishedDto } from './draft-unfinished.dto.js';

export class DraftClientsStepDto {
  @ApiProperty({ enum: ClientAnswer, enumName: 'BookingDraftClientAnswer' })
  awaits: ClientAnswer;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The typed name: «Новый клиент: Оля»',
  })
  typedName: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '+375 29 123-45-67',
    description: 'The typed number of a new client',
  })
  typedPhone: string | null;

  @ApiProperty({
    type: () => FoundClientDto,
    isArray: true,
    description: 'Of the typed text, up to five',
  })
  found: FoundClientDto[];

  @ApiProperty()
  totalFound: number;

  @ApiProperty({ type: () => DraftUnfinishedDto, nullable: true })
  unfinished: DraftUnfinishedDto | null;
}
