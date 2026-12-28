import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class HistoryRunDto {
  @ApiProperty({ type: String, format: 'uuid', description: 'From the opening.' })
  @IsUUID()
  runId: string;
}
