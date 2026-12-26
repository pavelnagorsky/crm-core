import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, Max, MaxLength, Min } from 'class-validator';

/** Who writes. The bots work only in private chats, so the id is also the chat. */
export class ClientBotPersonDto {
  @ApiProperty({ type: 'integer', format: 'int64' })
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  id: number;

  @ApiProperty({ description: 'First and last name in Telegram' })
  @IsString()
  @MaxLength(500)
  name: string;
}
