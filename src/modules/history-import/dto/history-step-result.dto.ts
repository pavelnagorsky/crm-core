import { ApiProperty } from '@nestjs/swagger';
import { HistoryStepStatus } from '../../bookings/enums/history-step-status.enum.js';
import { HistoryStepResult } from '../interfaces/history-step-result.interface.js';

export class HistoryStepResultDto {
  @ApiProperty({ type: String, format: 'uuid' })
  key: string;

  @ApiProperty({ enum: HistoryStepStatus, enumName: 'HistoryStepStatus' })
  status: HistoryStepStatus;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  bookingId: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Why it was refused' })
  code: string | null;

  @ApiProperty({ type: Object, nullable: true })
  details: unknown;

  static fromResult(result: HistoryStepResult): HistoryStepResultDto {
    return Object.assign(new HistoryStepResultDto(), result);
  }
}
