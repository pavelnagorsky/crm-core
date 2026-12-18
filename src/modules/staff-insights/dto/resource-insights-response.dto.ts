import { ApiProperty } from '@nestjs/swagger';
import { ResourceInsight } from '../interfaces/resource-insight.interface.js';
import { ResourceInsightItemDto } from './resource-insight-item.dto.js';

export class ResourceInsightsResponseDto {
  @ApiProperty({ type: () => ResourceInsightItemDto, isArray: true })
  items: ResourceInsightItemDto[];

  static fromInsights(insights: ResourceInsight[]): ResourceInsightsResponseDto {
    const dto = new ResourceInsightsResponseDto();
    dto.items = insights.map((insight) =>
      ResourceInsightItemDto.fromInsight(insight),
    );
    return dto;
  }
}
