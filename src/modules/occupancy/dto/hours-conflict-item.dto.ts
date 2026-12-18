import { ApiProperty } from '@nestjs/swagger';
import { HoursConflict } from '../interfaces/hours-conflict.interface.js';

export class HoursConflictItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  bookingId: string;

  @ApiProperty({ type: String, format: 'date', description: 'Location day of the visit' })
  date: string;

  @ApiProperty({ type: String, example: '22:00' })
  start: string;

  @ApiProperty({ type: String, example: '24:00' })
  end: string;

  @ApiProperty({ type: String, description: 'Staff member or resource of the visit line' })
  performerName: string;

  @ApiProperty({ type: String })
  clientName: string;

  static from(conflict: HoursConflict): HoursConflictItemDto {
    return Object.assign(new HoursConflictItemDto(), conflict);
  }
}
