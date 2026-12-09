import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsServiceCategoryDto {
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'Null: services without a category' })
  categoryId: string | null;

  @ApiProperty({ type: String, nullable: true })
  name: string | null;

  @ApiProperty({ type: Number })
  revenue: number;

  @ApiProperty({ type: Number, description: 'Share of all services revenue, percent' })
  sharePct: number;

  @ApiProperty({ type: Number, nullable: true, description: 'Against the previous period; null without comparison' })
  deltaPct: number | null;
}
