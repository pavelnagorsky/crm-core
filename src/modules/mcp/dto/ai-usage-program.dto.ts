import { ApiProperty } from '@nestjs/swagger';

export class AiUsageProgramDto {
  @ApiProperty({
    example: 'ChatGPT',
    description: 'Program name as it calls itself',
  })
  clientName: string;

  @ApiProperty({ description: 'Brands that called it in 30 days' })
  brands: number;

  @ApiProperty()
  calls: number;
}
