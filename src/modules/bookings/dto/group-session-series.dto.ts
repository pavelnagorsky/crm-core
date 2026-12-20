import { ApiProperty } from '@nestjs/swagger';
import { GroupSeries, GroupSeriesStatus } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';

/** The weekly repeat of a session. */
export class GroupSessionSeriesDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ enum: GroupSeriesStatus, enumName: 'GroupSeriesStatus' })
  status: GroupSeriesStatus;

  @ApiProperty({ type: [Number], description: '1..7, Monday first' })
  weekdays: number[];

  @ApiProperty({ type: Number, description: 'Minutes from local midnight' })
  startMinute: number;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'The last day; null - no end',
  })
  endsOn: string | null;

  static fromEntity(series: GroupSeries): GroupSessionSeriesDto {
    return Object.assign(new GroupSessionSeriesDto(), {
      id: series.id,
      status: series.status,
      weekdays: series.weekdays,
      startMinute: series.startMinute,
      endsOn: series.endsOn ? TimeUtils.dateOnlyStr(series.endsOn) : null,
    });
  }
}
