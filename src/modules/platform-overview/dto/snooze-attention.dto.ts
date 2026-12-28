import { ApiProperty } from '@nestjs/swagger';
import { IsDateString } from 'class-validator';
import { AttentionSubjectDto } from './attention-subject.dto.js';

export class SnoozeAttentionDto extends AttentionSubjectDto {
  @ApiProperty({ format: 'date-time' })
  @IsDateString()
  until: string;
}
