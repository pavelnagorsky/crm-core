import { ApiProperty } from '@nestjs/swagger';
import { AnswerRecord } from '../interfaces/answer-record.interface.js';

export class AnswerRecordDto implements AnswerRecord {
  @ApiProperty({ enum: ['booking', 'client'] })
  kind: AnswerRecord['kind'];

  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, example: '14:00 Анна Ковалёва' })
  label: string;
}
