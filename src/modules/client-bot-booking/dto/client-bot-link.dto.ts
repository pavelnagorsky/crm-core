import { ApiProperty } from '@nestjs/swagger';

export class ClientBotLinkDto {
  @ApiProperty({ example: 'https://t.me/lokon_zapis_bot?start=Ab3dE' })
  url: string;

  static from(url: string): ClientBotLinkDto {
    return Object.assign(new ClientBotLinkDto(), { url });
  }
}
