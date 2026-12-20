import { ApiProperty } from '@nestjs/swagger';
import { SeriesEnrollment } from '../interfaces/series-enrollment.interface.js';
import { MemberSessionBookingDto } from './member-session-booking.dto.js';
import { SkippedSessionDto } from './skipped-session.dto.js';

export class SeriesEnrollmentDto implements SeriesEnrollment {
  @ApiProperty({ type: [MemberSessionBookingDto], description: 'By time' })
  booked: MemberSessionBookingDto[];

  @ApiProperty({ type: [SkippedSessionDto], description: 'By time' })
  skipped: SkippedSessionDto[];
}
