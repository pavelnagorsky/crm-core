import { ApiProperty } from '@nestjs/swagger';

export class TelegramPersonDto {
  @ApiProperty()
  firstName: string;

  @ApiProperty()
  name: string;
}
