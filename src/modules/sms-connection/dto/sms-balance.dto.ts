import { ApiProperty } from '@nestjs/swagger';

export class SmsBalanceDto {
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Messages left; null: the service does not count them',
  })
  sms: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '22.00',
    description: 'Money left; null: unknown',
  })
  money: string | null;
}
