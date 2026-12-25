import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { TelegramContactDto } from './telegram-contact.dto.js';

export class ConnectTelegramDto extends TelegramContactDto {
  @ApiProperty({ description: 'From /start of the t.me link' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  token: string;
}
