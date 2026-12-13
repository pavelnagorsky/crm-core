import { ApiProperty } from '@nestjs/swagger';

export class MailingSendClientDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: String })
  phone: string;
}
