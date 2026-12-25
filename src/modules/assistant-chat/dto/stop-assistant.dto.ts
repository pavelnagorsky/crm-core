import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';

export class StopAssistantDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  draftId: number;
}
