import { ApiProperty } from '@nestjs/swagger';
import { AiSpendingDto } from './ai-spending.dto.js';
import { BrandAiSpendingDto } from './brand-ai-spending.dto.js';

export class AiSpendingResponseDto {
  @ApiProperty({ type: () => AiSpendingDto })
  total: AiSpendingDto;

  @ApiProperty({
    type: () => BrandAiSpendingDto,
    isArray: true,
    description: 'The most expensive first',
  })
  brands: BrandAiSpendingDto[];
}
