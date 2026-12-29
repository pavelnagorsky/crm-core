import { ApiProperty } from '@nestjs/swagger';

export class SentAttentionCardsDto {
  @ApiProperty({ type: Number, description: 'Cards on their way to the chat' })
  count: number;
}
