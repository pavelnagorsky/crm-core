import { ApiProperty } from '@nestjs/swagger';
import { ClientImportRowReason } from '../enums/client-import-row-reason.enum.js';
import { ClientImportFailedRow } from '../interfaces/client-import-failed-row.interface.js';

export class ClientImportFailedRowDto {
  @ApiProperty({ type: Number, description: 'Row number on the sheet' })
  row: number;

  @ApiProperty({
    enum: ClientImportRowReason,
    enumName: 'ClientImportRowReason',
  })
  reason: ClientImportRowReason;

  constructor(failed: ClientImportFailedRow) {
    this.row = failed.row;
    this.reason = failed.reason;
  }
}
