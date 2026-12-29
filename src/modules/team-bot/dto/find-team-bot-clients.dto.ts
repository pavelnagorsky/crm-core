import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';
import { SEARCH_LENGTH } from '../constants/team-bot.constants.js';

export class FindTeamBotClientsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  brandId: string;

  @ApiProperty({
    maxLength: SEARCH_LENGTH,
    description:
      'The start of a name, the last four digits of a phone or the whole of it',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(SEARCH_LENGTH)
  query: string;
}
