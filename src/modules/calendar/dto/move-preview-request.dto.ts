import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { IsLocalDateTime } from '../../../shared/time/decorators/is-local-date-time.validator.js';

export class MovePreviewRequestDto {
  @ApiProperty({
    type: String,
    example: '2026-12-05T14:00:00',
    description: 'The new start, location time without an offset',
  })
  @IsLocalDateTime()
  startAt: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description: 'Who takes the visit; without it the staff stays',
  })
  @IsOptional()
  @IsUUID()
  staffId?: string;
}
