import { ApiProperty } from '@nestjs/swagger';
import { SourcesFunnelStep } from '../enums/sources-funnel-step.enum.js';

export class AnalyticsFunnelStepDto {
  @ApiProperty({ enum: SourcesFunnelStep })
  step: SourcesFunnelStep;

  @ApiProperty({ type: Number, nullable: true, description: 'Null for a step that is not counted yet' })
  count: number | null;

  @ApiProperty({ type: Number, nullable: true, description: 'Share of the first step, at most 100' })
  pctOfFirst: number | null;

  @ApiProperty({ type: Number, nullable: true, description: 'The same step in the previous period; null without comparison' })
  previous: number | null;
}
