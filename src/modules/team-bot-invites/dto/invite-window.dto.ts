import { ApiProperty } from '@nestjs/swagger';

export class InviteWindowDto {
  @ApiProperty({ example: '11:00' })
  from: string;

  @ApiProperty({ example: '14:00' })
  to: string;
}
