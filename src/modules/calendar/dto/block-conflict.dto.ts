import { ApiProperty } from '@nestjs/swagger';
import { BlockConflictView } from '../interfaces/block-conflict-view.interface.js';

export class BlockConflictDto {
  @ApiProperty({ type: String, format: 'uuid' })
  bookingId: string;

  @ApiProperty({ type: Number, description: 'Brand booking number' })
  number: number;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Start of the staff member part of the visit',
  })
  startAt: string;

  @ApiProperty({ type: String, format: 'date-time' })
  endAt: string;

  @ApiProperty({ type: String })
  clientName: string;

  @ApiProperty({ type: String, format: 'uuid' })
  staffId: string;

  @ApiProperty({ type: String })
  staffName: string;

  static fromView(view: BlockConflictView): BlockConflictDto {
    return Object.assign(new BlockConflictDto(), {
      ...view,
      startAt: view.startAt.toISOString(),
      endAt: view.endAt.toISOString(),
    });
  }
}
