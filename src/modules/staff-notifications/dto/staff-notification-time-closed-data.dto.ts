import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationKind } from '@prisma/client';

/** TIME_CLOSED: a master closed or opened their own time. */
export class StaffNotificationTimeClosedDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.TIME_CLOSED] })
  kind: typeof StaffNotificationKind.TIME_CLOSED;

  @ApiProperty({ type: Boolean, description: 'False: the time is open again' })
  closed: boolean;

  @ApiProperty({ type: String })
  staffName: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt: string;

  @ApiProperty({ type: String, format: 'date-time' })
  endAt: string;

  @ApiProperty({
    type: Boolean,
    description: 'A weekly series; the instants are of its first repeat',
  })
  repeating: boolean;

  @ApiProperty({
    type: Number,
    description: 'Visits inside the closed time, 0 when it was opened',
  })
  bookingCount: number;
}
