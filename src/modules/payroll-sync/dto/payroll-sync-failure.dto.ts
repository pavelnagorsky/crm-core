import { ApiProperty } from '@nestjs/swagger';
import { PayrollSyncFailureKind } from '../enums/payroll-sync-failure-kind.enum.js';
import { PayrollSyncFailure } from '../interfaces/payroll-sync-failure.interface.js';

export class PayrollSyncFailureDto {
  @ApiProperty({
    enum: PayrollSyncFailureKind,
    enumName: 'PayrollSyncFailureKind',
  })
  kind: PayrollSyncFailureKind;

  @ApiProperty({ type: String, description: 'The visit or the sale.' })
  sourceId: string;

  @ApiProperty({
    type: String,
    example: '2026-05-12',
    description: 'The location day of the visit or the sale.',
  })
  date: string;

  @ApiProperty({
    type: String,
    isArray: true,
    description: 'Masters of the visit or sellers of the sale.',
  })
  staffNames: string[];

  static fromEntity(entity: PayrollSyncFailure): PayrollSyncFailureDto {
    return Object.assign(new PayrollSyncFailureDto(), entity);
  }
}
