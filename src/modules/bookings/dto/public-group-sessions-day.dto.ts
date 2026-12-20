import { ApiProperty } from '@nestjs/swagger';
import { PublicGroupSessionsDay } from '../interfaces/public-group-sessions-day.interface.js';
import { PublicGroupSessionDto } from './public-group-session.dto.js';

export class PublicGroupSessionsDayDto {
  @ApiProperty({
    type: String,
    format: 'date',
    description: 'YYYY-MM-DD in the location timezone',
  })
  date: string;

  @ApiProperty({ type: () => PublicGroupSessionDto, isArray: true })
  sessions: PublicGroupSessionDto[];

  static fromResult(day: PublicGroupSessionsDay): PublicGroupSessionsDayDto {
    return {
      date: day.date,
      sessions: day.sessions.map(PublicGroupSessionDto.fromResult),
    };
  }
}
