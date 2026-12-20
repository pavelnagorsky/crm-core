import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';
import { GroupSessionChangeDto } from './group-session-change.dto.js';

export class UpdateGroupSessionDto extends GroupSessionChangeDto {
  @ApiProperty({
    type: Number,
    description: 'Version of the session on the screen; 409 when it changed',
  })
  @IsInt()
  @Min(0)
  expectedVersion: number;
}
