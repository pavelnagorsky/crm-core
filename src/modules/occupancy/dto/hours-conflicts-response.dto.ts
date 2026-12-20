import { ApiProperty } from '@nestjs/swagger';
import { HoursConflictsResult } from '../interfaces/hours-conflicts-result.interface.js';
import { HoursConflictItemDto } from './hours-conflict-item.dto.js';
import { HoursSessionConflictDto } from './hours-session-conflict.dto.js';

export class HoursConflictsResponseDto {
  @ApiProperty({
    type: Number,
    description: 'Upcoming visits the edit leaves outside the working time',
  })
  total: number;

  @ApiProperty({
    type: () => HoursConflictItemDto,
    isArray: true,
    description: 'The first 20 by time',
  })
  items: HoursConflictItemDto[];

  @ApiProperty({
    type: Number,
    description:
      'Group sessions on the days the edit closes. They stay: staff cancel them. Participants are not among the visits',
  })
  sessionTotal: number;

  @ApiProperty({
    type: () => HoursSessionConflictDto,
    isArray: true,
    description: 'The first 20 by time',
  })
  sessions: HoursSessionConflictDto[];

  static from(result: HoursConflictsResult): HoursConflictsResponseDto {
    const dto = new HoursConflictsResponseDto();
    dto.total = result.total;
    dto.items = result.items.map((item) => HoursConflictItemDto.from(item));
    dto.sessionTotal = result.sessionTotal;
    dto.sessions = result.sessions.map((item) =>
      HoursSessionConflictDto.from(item),
    );
    return dto;
  }
}
