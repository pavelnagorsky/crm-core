import { ApiProperty } from '@nestjs/swagger';

export class TelegramAiAllowanceDto {
  @ApiProperty()
  used: number;

  @ApiProperty()
  limit: number;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'Null: a trial, it is not renewed',
  })
  renewsOn: string | null;
}
