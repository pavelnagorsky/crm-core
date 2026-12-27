import { ApiProperty } from '@nestjs/swagger';
import { PlatformAttentionReason } from '@prisma/client';
import { AttentionReport } from '../interfaces/attention-report.interface.js';
import { PlatformAttentionItemDto } from './platform-attention-item.dto.js';

export class AttentionDto {
  @ApiProperty({ type: () => PlatformAttentionItemDto, isArray: true })
  today: PlatformAttentionItemDto[];

  @ApiProperty({
    type: () => PlatformAttentionItemDto,
    isArray: true,
    description: '«Присмотреться»',
  })
  watch: PlatformAttentionItemDto[];

  @ApiProperty({ description: 'How many reasons are put off' })
  snoozed: number;

  @ApiProperty({
    enum: PlatformAttentionReason,
    enumName: 'PlatformAttentionReason',
    isArray: true,
    description: 'Reasons that could not be read',
  })
  failed: PlatformAttentionReason[];

  static fromReport(report: AttentionReport): AttentionDto {
    return Object.assign(new AttentionDto(), {
      today: report.today.map((line) =>
        PlatformAttentionItemDto.fromLine(line, report),
      ),
      watch: report.watch.map((line) =>
        PlatformAttentionItemDto.fromLine(line, report),
      ),
      snoozed: report.snoozed.length,
      failed: report.failed,
    });
  }
}
