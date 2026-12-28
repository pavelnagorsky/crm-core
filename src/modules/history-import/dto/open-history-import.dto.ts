import { ApiProperty } from '@nestjs/swagger';
import {
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class OpenHistoryImportDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Where the history starts. Only the first opening sets it.',
  })
  @IsDateString()
  from: string;

  @ApiProperty({ type: String, maxLength: 64 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  planVersion: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description: 'The run to go on with after a break; without it a live run of someone else answers 409.',
  })
  @IsOptional()
  @IsUUID()
  runId?: string;
}
