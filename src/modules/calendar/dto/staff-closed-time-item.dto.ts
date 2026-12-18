import { ApiProperty } from '@nestjs/swagger';
import { StaffKind } from '@prisma/client';
import { ClosedTimeItemDto } from './closed-time-item.dto.js';

/** Time inside the view bounds when one staff member is not working. */
export class StaffClosedTimeItemDto extends ClosedTimeItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  staffId: string;

  @ApiProperty({
    enum: StaffKind,
    enumName: 'StaffKind',
    description: 'PERSON or RESOURCE: the kind of the calendar column',
  })
  kind: StaffKind;
}
