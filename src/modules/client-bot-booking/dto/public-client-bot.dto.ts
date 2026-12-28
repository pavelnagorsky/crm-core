import { ApiProperty } from '@nestjs/swagger';

export class PublicClientBotDto {
  @ApiProperty({ example: 'https://t.me/lokon_zapis_bot?start=Ab3dE' })
  url: string;

  static from(url: string): PublicClientBotDto {
    return Object.assign(new PublicClientBotDto(), { url });
  }
}
