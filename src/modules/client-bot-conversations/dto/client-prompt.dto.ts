import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsPositive } from 'class-validator';

export class ClientPromptDto {
  @ApiProperty({
    type: Number,
    description: 'The message «Напишите ответ» of the bot',
  })
  @IsInt()
  @IsPositive()
  messageId: number;
}
