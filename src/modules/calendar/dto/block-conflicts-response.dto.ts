import { ApiProperty } from '@nestjs/swagger';
import { BlockConflicts } from '../interfaces/block-conflicts.interface.js';
import { BlockConflictDto } from './block-conflict.dto.js';
import { BlockSessionConflictDto } from './block-session-conflict.dto.js';

export class BlockConflictsResponseDto {
  @ApiProperty({
    type: () => BlockConflictDto,
    isArray: true,
    description: 'Visits inside the block, by start time, up to 20',
  })
  items: BlockConflictDto[];

  @ApiProperty({ type: Number, description: 'All visits inside the block' })
  total: number;

  @ApiProperty({
    type: [String],
    format: 'uuid',
    description:
      'Ids of the visits inside the block (up to 200), for the bulk cancellation',
  })
  bookingIds: string[];

  @ApiProperty({
    type: () => BlockSessionConflictDto,
    isArray: true,
    description:
      'Group sessions inside the block, by start time, up to 20. Their participants are not among `items`. The block cancels nothing.',
  })
  sessions: BlockSessionConflictDto[];

  @ApiProperty({
    type: Number,
    description: 'All group sessions inside the block',
  })
  sessionTotal: number;

  static fromConflicts(conflicts: BlockConflicts): BlockConflictsResponseDto {
    return Object.assign(new BlockConflictsResponseDto(), {
      items: conflicts.items.map((item) => BlockConflictDto.fromView(item)),
      total: conflicts.total,
      bookingIds: conflicts.bookingIds,
      sessions: conflicts.sessions.map((session) =>
        BlockSessionConflictDto.fromView(session),
      ),
      sessionTotal: conflicts.sessionTotal,
    });
  }
}
