import { ApiProperty } from '@nestjs/swagger';
import { HistoryImport } from '@prisma/client';
import { DomainEventBacklog } from '../../domain-events/interfaces/domain-event-backlog.interface.js';

export class HistoryImportStateDto {
  @ApiProperty({ type: Boolean, description: 'A run may write now.' })
  isOpen: boolean;

  @ApiProperty({ type: String })
  planVersion: string;

  @ApiProperty({
    type: Boolean,
    description:
      'A later run came with another plan: the past was written by the older one.',
  })
  isPlanChanged: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  startedFrom: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  filledTo: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  openUntil: Date;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'Null: the filling is not finished and background jobs skip the business.',
  })
  closedAt: Date | null;

  @ApiProperty({
    type: Number,
    description: 'Events the accruals have not handled yet.',
  })
  pendingEvents: number;

  @ApiProperty({
    type: Number,
    description: 'Events given up after every retry.',
  })
  failedEvents: number;

  static fromEntity(
    row: HistoryImport,
    backlog: DomainEventBacklog,
  ): HistoryImportStateDto {
    const dto = new HistoryImportStateDto();
    dto.isOpen = !row.closedAt && row.openUntil > new Date();
    dto.planVersion = row.planVersion;
    dto.isPlanChanged = row.isPlanChanged;
    dto.startedFrom = row.startedFrom;
    dto.filledTo = row.filledTo;
    dto.openUntil = row.openUntil;
    dto.closedAt = row.closedAt;
    dto.pendingEvents = backlog.pending;
    dto.failedEvents = backlog.failed;
    return dto;
  }
}
