import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { TelegramContactDto } from '../../telegram/dto/telegram-contact.dto.js';

export class OpenClientBotCreationDto extends TelegramContactDto {
  @ApiProperty({ description: 'From /start=nb_<token>, without «nb_»' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  token: string;
}
