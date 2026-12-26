import { ApiProperty } from '@nestjs/swagger';
import { ClientReplyStatus } from '../enums/client-reply-status.enum.js';
import { ClientQuestionCardDto } from './client-question-card.dto.js';

export class ClientReplyResultDto {
  @ApiProperty({ enum: ClientReplyStatus, enumName: 'ClientReplyStatus' })
  status: ClientReplyStatus;

  @ApiProperty({
    type: () => ClientQuestionCardDto,
    nullable: true,
    description: 'null with NOT_A_QUESTION and UNCLEAR',
  })
  card: ClientQuestionCardDto | null;
}
