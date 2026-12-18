import { ApiProperty } from '@nestjs/swagger';
import { HoursConflictsResult } from '../interfaces/hours-conflicts-result.interface.js';
import { HoursConflictItemDto } from './hours-conflict-item.dto.js';

export class HoursConflictsResponseDto {
  @ApiProperty({ type: Number, description: 'Upcoming visits the edit leaves outside the working time' })
  total: number;

  @ApiProperty({ type: () => HoursConflictItemDto, isArray: true, description: 'The first 20 by time' })
  items: HoursConflictItemDto[];

  static from(result: HoursConflictsResult): HoursConflictsResponseDto {
    const dto = new HoursConflictsResponseDto();
    dto.total = result.total;
    dto.items = result.items.map((item) => HoursConflictItemDto.from(item));
    return dto;
  }
}
