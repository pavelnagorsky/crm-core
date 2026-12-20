import { ApiProperty } from '@nestjs/swagger';
import { GroupSessionChangePreview } from '../interfaces/group-session-change-preview.interface.js';
import { GroupSessionConflictDto } from './group-session-conflict.dto.js';

/** What an edit or a cancellation will touch, shown before it is confirmed. */
export class GroupSessionChangePreviewDto {
  @ApiProperty({ type: Number, description: 'Sessions the scope takes' })
  sessions: number;

  @ApiProperty({
    type: Number,
    description: 'Of them, on days the new rule does not have',
  })
  cancelled: number;

  @ApiProperty({ type: Number, description: 'New sessions on new weekdays' })
  created: number;

  @ApiProperty({ type: Number, description: 'Bookings of these sessions' })
  bookings: number;

  @ApiProperty({ type: Number, description: 'Seats of these bookings' })
  seats: number;

  @ApiProperty({
    type: Number,
    description: 'Of them, bookings that use a visit of an abonement',
  })
  abonementBookings: number;

  @ApiProperty({ type: () => [GroupSessionConflictDto] })
  conflicts: GroupSessionConflictDto[];

  static from({
    timezone,
    conflicts,
    ...counts
  }: GroupSessionChangePreview): GroupSessionChangePreviewDto {
    return {
      ...counts,
      conflicts: conflicts.map((conflict) =>
        GroupSessionConflictDto.from(conflict, timezone),
      ),
    };
  }
}
