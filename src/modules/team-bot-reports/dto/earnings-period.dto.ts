import { ApiProperty } from '@nestjs/swagger';

export class EarningsPeriodDto {
  @ApiProperty({ format: 'date' })
  from: string;

  @ApiProperty({ format: 'date', description: 'Included' })
  to: string;

  @ApiProperty({ example: '320,00 BYN' })
  total: string;

  @ApiProperty({ description: 'How many accruals' })
  count: number;
}
