import { ApiProperty } from '@nestjs/swagger';
import { AiFeature } from '@prisma/client';
import { AiPersonUsageDto } from './ai-person-usage.dto.js';
import { AiUsageRequestsDto } from './ai-usage-requests.dto.js';

export class AiUsageDto {
  @ApiProperty({ enum: AiFeature, enumName: 'AiFeature' })
  feature: AiFeature;

  @ApiProperty({
    type: () => AiUsageRequestsDto,
    nullable: true,
    description: 'Of the current period; null: the AI is off',
  })
  requests: AiUsageRequestsDto | null;

  @ApiProperty({
    type: () => AiPersonUsageDto,
    isArray: true,
    description: 'Who used the requests of the period, the most active first',
  })
  people: AiPersonUsageDto[];
}
