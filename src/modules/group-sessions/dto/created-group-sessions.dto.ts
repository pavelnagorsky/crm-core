import { ApiProperty } from '@nestjs/swagger';
import { CreatedGroupSessions } from '../interfaces/created-group-sessions.interface.js';

export class CreatedGroupSessionsDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    description: 'The first session',
  })
  sessionId: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  seriesId: string | null;

  @ApiProperty({ type: Number, description: 'Sessions created now' })
  count: number;

  @ApiProperty({
    type: [String],
    description: 'Days skipped because the location is closed, YYYY-MM-DD',
  })
  closedDates: string[];

  static from(created: CreatedGroupSessions): CreatedGroupSessionsDto {
    const [first] = created.sessions;
    return {
      sessionId: first.id,
      startAt: first.startAt.toISOString(),
      seriesId: created.seriesId,
      count: created.sessions.length,
      closedDates: created.closedDates,
    };
  }
}
