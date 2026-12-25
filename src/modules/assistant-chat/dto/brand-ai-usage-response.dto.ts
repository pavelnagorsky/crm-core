import { ApiProperty } from '@nestjs/swagger';
import { AiUsageDto } from './ai-usage.dto.js';

export class BrandAiUsageResponseDto {
  @ApiProperty({ type: () => AiUsageDto, isArray: true })
  features: AiUsageDto[];
}
