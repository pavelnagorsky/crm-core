import { ApiProperty } from '@nestjs/swagger';
import { SessionStaffProblem } from '../../group-sessions/enums/session-staff-problem.enum.js';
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

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description:
      'GROUP_SESSION_STAFF: the first of the sessions; `title` is its service, `startAt` its start.',
  })
  groupSessionId?: string;

  @ApiProperty({ type: String, required: false })
  staffName?: string;

  @ApiProperty({ type: String, format: 'date-time', required: false })
  startAt?: string;

  @ApiProperty({
    enum: SessionStaffProblem,
    enumName: 'SessionStaffProblem',
    required: false,
  })
  staffProblem?: SessionStaffProblem;
}
