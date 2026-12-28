import { ApiProperty } from '@nestjs/swagger';
import { HistoryImport } from '@prisma/client';

export class HistoryImportOpenedDto {
  @ApiProperty({ type: String, format: 'uuid', description: 'Goes with every request of the run.' })
  runId: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startedFrom: Date;

  @ApiProperty({ type: String, format: 'date-time', description: 'Steps before it are not accepted.' })
  filledTo: Date;

  static fromEntity(row: HistoryImport): HistoryImportOpenedDto {
    const dto = new HistoryImportOpenedDto();
    dto.runId = row.runId;
    dto.startedFrom = row.startedFrom;
    dto.filledTo = row.filledTo;
    return dto;
  }
}
