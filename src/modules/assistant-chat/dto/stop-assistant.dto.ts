import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, Min } from 'class-validator';

export class StopAssistantDto {
  @ApiPropertyOptional({
    description: 'Of the growing message; without it, whatever is answered now',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  draftId?: number;
}
