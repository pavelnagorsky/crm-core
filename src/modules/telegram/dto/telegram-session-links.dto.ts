import { ApiProperty } from '@nestjs/swagger';

/** Pages of the cabinet, absolute. */
export class TelegramSessionLinksDto {
  @ApiProperty()
  cabinet: string;

  @ApiProperty()
  notifications: string;

  @ApiProperty()
  support: string;
}
