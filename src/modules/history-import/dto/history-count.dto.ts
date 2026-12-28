import { ApiProperty } from '@nestjs/swagger';

export class HistoryCountDto {
  @ApiProperty({ type: Number, description: 'How many are new' })
  created: number;

  static of(created: number): HistoryCountDto {
    return Object.assign(new HistoryCountDto(), { created });
  }
}
