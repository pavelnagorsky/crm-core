import { ApiProperty } from '@nestjs/swagger';

export class AiUsageToolDto {
  @ApiProperty({ example: 'get_report' })
  tool: string;

  @ApiProperty()
  calls: number;

  @ApiProperty()
  errors: number;
}
