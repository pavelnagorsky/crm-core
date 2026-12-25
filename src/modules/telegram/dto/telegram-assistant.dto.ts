import { ApiProperty } from '@nestjs/swagger';
import { TelegramAiAllowanceDto } from './telegram-ai-allowance.dto.js';

export class TelegramAssistantDto {
  @ApiProperty()
  on: boolean;

  @ApiProperty({
    type: () => TelegramAiAllowanceDto,
    nullable: true,
    description: 'Of the business. Null: the AI is off or nothing is counted',
  })
  allowance: TelegramAiAllowanceDto | null;
}
