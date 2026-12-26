import { ApiProperty } from '@nestjs/swagger';

export class ClientDialogsSummaryDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Of the bot open to clients, null: the business has none',
  })
  botUsername: string | null;

  @ApiProperty({ type: Number, description: 'Clients who wait for an answer' })
  waitingCount: number;
}
