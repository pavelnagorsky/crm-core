import { ApiProperty } from '@nestjs/swagger';

export class StaffNotificationTextChangeDto {
  @ApiProperty({ type: String, example: 'Было' })
  label: string;

  @ApiProperty({ type: String, example: '5 декабря, 14:00' })
  value: string;
}
