import { ApiProperty } from '@nestjs/swagger';
import { SlotConflictReason } from '../../calendar/enums/slot-conflict-reason.enum.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { StaffTimeConflict } from '../../calendar/interfaces/staff-time-conflict.interface.js';
import { StaffTimeItem } from '../../calendar/interfaces/staff-time-item.interface.js';

/** What holds the staff member at the time of a session: also the payload of GROUP_SESSION_STAFF_BUSY. */
export class GroupSessionConflictDto {
  @ApiProperty({ type: String, format: 'date' })
  date: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt: string;

  @ApiProperty({ enum: SlotConflictReason, enumName: 'SlotConflictReason' })
  reason: SlotConflictReason;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'The service of the booking or session, the title of the block',
  })
  label: string | null;

  static from(
    { item, reason, label }: StaffTimeConflict<StaffTimeItem>,
    timezone: string,
  ): GroupSessionConflictDto {
    return {
      date: TimeUtils.zonedDateStr(item.startAt, timezone),
      startAt: item.startAt.toISOString(),
      reason,
      label,
    };
  }
}
