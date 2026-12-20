import { ApiProperty } from '@nestjs/swagger';
import { SkippedSession } from '../interfaces/skipped-session.interface.js';

export class SkippedSessionDto implements SkippedSession {
  @ApiProperty({ type: String, format: 'uuid' })
  sessionId: string;

  @ApiProperty({ type: Date })
  startAt: Date;

  @ApiProperty({
    type: String,
    example: 'GROUP_SESSION_FULL',
    description:
      'Error code: GROUP_SESSION_FULL; BOOKING_GROUP_CLIENT_EXISTS - the client has a booking there already; BOOKING_ALREADY_CANCELLED - it was cancelled before',
  })
  reason: string;
}
