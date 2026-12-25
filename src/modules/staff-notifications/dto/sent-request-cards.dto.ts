import { ApiProperty } from '@nestjs/swagger';

export class SentRequestCardsDto {
  @ApiProperty({ type: Number, description: 'Cards on their way to the chat' })
  count: number;
}
