import { ApiProperty } from '@nestjs/swagger';
import { AiSpending } from '../interfaces/ai-spending.interface.js';

export class AiSpendingDto {
  @ApiProperty({ description: 'All of them, not counted and failed ones too' })
  requests: number;

  @ApiProperty()
  inputTokens: number;

  @ApiProperty()
  outputTokens: number;

  @ApiProperty({
    type: String,
    example: '1.2345',
    description: 'US dollars, as the provider tells',
  })
  cost: string;

  static of(spending: AiSpending): AiSpendingDto {
    return AiSpendingDto.fill(new AiSpendingDto(), spending);
  }

  protected static fill<T extends AiSpendingDto>(
    dto: T,
    { requests, inputTokens, outputTokens, cost }: AiSpending,
  ): T {
    return Object.assign(dto, {
      requests,
      inputTokens,
      outputTokens,
      cost: cost.toFixed(4),
    });
  }
}
