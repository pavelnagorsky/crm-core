import { ApiProperty } from '@nestjs/swagger';
import { PayrollSyncFailureKind } from '../enums/payroll-sync-failure-kind.enum.js';
import { PayrollSyncFailure } from '../interfaces/payroll-sync-failure.interface.js';

export class PayrollSyncFailureDto {
  @ApiProperty({
    enum: PayrollSyncFailureKind,
    enumName: 'PayrollSyncFailureKind',
  })
  kind: PayrollSyncFailureKind;

  @ApiProperty({
    type: String,
    description: 'The visit, the sale or the group session.',
  })
  sourceId: string;

  @ApiProperty({
    type: String,
    example: '2026-05-12',
    description: 'The location day of the visit, the sale or the session.',
  })
  date: string;

  @ApiProperty({
    type: String,
    isArray: true,
    description:
      'Masters of the visit, sellers of the sale or the trainer of the session.',
  })
  staffNames: string[];

  static fromEntity(entity: PayrollSyncFailure): PayrollSyncFailureDto {
    return Object.assign(new PayrollSyncFailureDto(), entity);
  }
}
