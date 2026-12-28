import { ApiProperty } from '@nestjs/swagger';
import { ClientQuestionCardDto } from './client-question-card.dto.js';

export class ClientPromptResultDto {
  @ApiProperty({
    type: () => ClientQuestionCardDto,
    nullable: true,
    description:
      'null: a reply to the message goes to the client. A card: answering is not possible now',
  })
  card: ClientQuestionCardDto | null;
}
