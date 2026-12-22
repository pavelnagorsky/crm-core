import { ApiProperty } from '@nestjs/swagger';
import { AiUsageStats } from '../../assistant-tools/interfaces/ai-usage-stats.interface.js';
import { AiUsageProgramDto } from './ai-usage-program.dto.js';
import { AiUsageToolDto } from './ai-usage-tool.dto.js';

/** «Салоны за 30 дней» of the admin page: brand calls only, platform connections are not counted. */
export class AiUsageResponseDto {
  @ApiProperty({ description: 'Brands with a working connection now' })
  connectedBrands: number;

  @ApiProperty({ description: 'Brands with calls in the last 7 days' })
  activeBrands: number;

  @ApiProperty({ description: 'Calls in the last 30 full days' })
  calls: number;

  @ApiProperty({ type: () => AiUsageProgramDto, isArray: true })
  programs: AiUsageProgramDto[];

  @ApiProperty({ type: () => AiUsageToolDto, isArray: true })
  tools: AiUsageToolDto[];

  static from(
    stats: AiUsageStats,
    connectedBrands: number,
  ): AiUsageResponseDto {
    const dto = new AiUsageResponseDto();
    dto.connectedBrands = connectedBrands;
    dto.activeBrands = stats.activeBrands;
    dto.calls = stats.calls;
    dto.programs = stats.programs.map((program) => ({ ...program }));
    dto.tools = stats.tools.map((tool) => ({ ...tool }));
    return dto;
  }
}
