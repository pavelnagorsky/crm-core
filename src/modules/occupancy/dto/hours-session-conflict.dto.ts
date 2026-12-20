import { ApiProperty } from '@nestjs/swagger';
import { HoursSessionConflict } from '../interfaces/hours-session-conflict.interface.js';

export class HoursSessionConflictDto {
  @ApiProperty({ type: String, format: 'uuid' })
  groupSessionId: string;

  @ApiProperty({
    type: String,
    format: 'date',
    description: 'Location day of the session',
  })
  date: string;

  @ApiProperty({ type: String, example: '19:00' })
  start: string;

  @ApiProperty({ type: String, example: '20:00' })
  end: string;

  @ApiProperty({ type: String, description: 'The service of the session' })
  title: string;

  @ApiProperty({ type: String })
  staffName: string;

  static from(conflict: HoursSessionConflict): HoursSessionConflictDto {
    return Object.assign(new HoursSessionConflictDto(), conflict);
  }
}
