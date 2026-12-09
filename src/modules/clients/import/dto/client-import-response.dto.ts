import { ApiProperty } from '@nestjs/swagger';
import { ClientImportResult } from '../interfaces/client-import-result.interface.js';
import { ClientImportFailedRowDto } from './client-import-failed-row.dto.js';

export class ClientImportResponseDto {
  @ApiProperty({ type: Number })
  successCount: number;

  @ApiProperty({ type: Number, description: 'Phones the brand already has' })
  existingCount: number;

  @ApiProperty({
    type: Number,
    description: 'Repeats of a phone within the file, merged into one client',
  })
  mergedCount: number;

  @ApiProperty({
    type: Number,
    deprecated: true,
    description: 'existingCount + mergedCount',
  })
  duplicateCount: number;

  @ApiProperty({ type: Number })
  errorCount: number;

  @ApiProperty({
    type: [ClientImportFailedRowDto],
    description: 'The first 200 skipped rows',
  })
  failedRows: ClientImportFailedRowDto[];

  @ApiProperty({ type: Boolean, description: 'More rows were skipped' })
  failedRowsTruncated: boolean;

  constructor(result: ClientImportResult) {
    this.successCount = result.successCount;
    this.existingCount = result.existingCount;
    this.mergedCount = result.mergedCount;
    this.duplicateCount = result.existingCount + result.mergedCount;
    this.errorCount = result.errorCount;
    this.failedRows = result.failedRows.map(
      (failed) => new ClientImportFailedRowDto(failed),
    );
    this.failedRowsTruncated = result.failedRowsTruncated;
  }
}
