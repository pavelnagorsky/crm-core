import { ApiProperty } from '@nestjs/swagger';
import { AttentionKind } from '../enums/attention-kind.enum.js';

export class AttentionItemDto {
  @ApiProperty({ enum: AttentionKind, enumName: 'AttentionKind' })
  kind: AttentionKind;

  @ApiProperty({ type: Number })
  count: number;

  @ApiProperty({ type: Number, required: false })
  overdueCount?: number;

  @ApiProperty({ type: String, required: false })
  title?: string;

  @ApiProperty({ type: String, required: false })
  quantity?: string;

  @ApiProperty({ type: String, required: false })
  unit?: string;

  @ApiProperty({ type: Number, required: false })
  rating?: number;

  @ApiProperty({ type: String, required: false })
  excerpt?: string;

  @ApiProperty({ type: Number, required: false })
  certificates?: number;

  @ApiProperty({ type: Number, required: false })
  abonements?: number;

  @ApiProperty({ type: String, format: 'date-time', required: false })
  endsAt?: string;
}
