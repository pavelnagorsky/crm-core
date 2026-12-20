import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { GROUP_SESSION_REASON_MAX } from '../constants/group-sessions.constants.js';
import { GroupSessionScope } from '../enums/group-session-scope.enum.js';

export class CancelGroupSessionDto {
  @ApiProperty({
    enum: GroupSessionScope,
    enumName: 'GroupSessionScope',
    description: 'FOLLOWING cancels the later sessions too and ends the series',
  })
  @IsEnum(GroupSessionScope)
  scope: GroupSessionScope;

  @ApiPropertyOptional({
    type: String,
    maxLength: GROUP_SESSION_REASON_MAX,
    description: 'Goes into the message to the clients',
  })
  @IsOptional()
  @IsString()
  @MaxLength(GROUP_SESSION_REASON_MAX)
  reason?: string;

  @ApiProperty({
    type: Number,
    description: 'Version of the session on the screen; 409 when it changed',
  })
  @IsInt()
  @Min(0)
  expectedVersion: number;
}
