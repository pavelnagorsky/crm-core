import { ApiProperty } from '@nestjs/swagger';
import { HistoryIntegrity } from '../interfaces/history-integrity.interface.js';

const DETAILS_MAX = 50;

export class HistoryIntegrityDto {
  @ApiProperty({ type: Boolean, description: 'Everything adds up and no event waits or is lost.' })
  isClean: boolean;

  @ApiProperty({ type: Number })
  pendingEvents: number;

  @ApiProperty({ type: Number })
  failedEvents: number;

  @ApiProperty({ type: Number })
  ledgerDifferences: number;

  @ApiProperty({ type: Number })
  payrollDifferences: number;

  @ApiProperty({ type: String, isArray: true, description: 'The first differences, for a person' })
  details: string[];

  static from({ backlog, ledger, payroll }: HistoryIntegrity): HistoryIntegrityDto {
    const dto = new HistoryIntegrityDto();
    dto.pendingEvents = backlog.pending;
    dto.failedEvents = backlog.failed;
    dto.ledgerDifferences = ledger.length;
    dto.payrollDifferences = payroll.length;
    dto.isClean = !backlog.pending && !backlog.failed && !ledger.length && !payroll.length;
    dto.details = [
      ...ledger.map((row) => `${row.check}: ${row.id} kept ${row.kept}, journal ${row.journal}`),
      ...payroll.map(
        (row) =>
          `Commission ${row.lineKey} of ${row.staffId} on ${row.originalOn}: ${row.current.toFixed(2)}, must be ${row.target.toFixed(2)}`,
      ),
    ].slice(0, DETAILS_MAX);
    return dto;
  }
}
