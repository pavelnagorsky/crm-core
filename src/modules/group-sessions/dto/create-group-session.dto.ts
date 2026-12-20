import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsISO8601,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';
import { GROUP_SESSION_SEATS_MAX } from '../constants/group-sessions.constants.js';
import { GroupSessionRepeatDto } from './group-session-repeat.dto.js';

export class CreateGroupSessionDto {
  @ApiProperty({ type: String, format: 'uuid', description: 'A group service' })
  @IsUUID()
  serviceId: string;

  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  staffId: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Start of the first session, an instant with an offset',
  })
  @IsISO8601({ strict: true })
  // Without an offset the server would read it in its own zone.
  @Matches(regularExpressions.isoZonedDateTime)
  startAt: string;

  @ApiPropertyOptional({
    type: Number,
    minimum: 1,
    maximum: 1440,
    description: 'By default the length of the service',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1440)
  durationMinutes?: number;

  @ApiPropertyOptional({
    type: Number,
    minimum: 1,
    maximum: GROUP_SESSION_SEATS_MAX,
    description: 'By default the seats of the service',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(GROUP_SESSION_SEATS_MAX)
  seats?: number;

  @ApiPropertyOptional({
    type: () => GroupSessionRepeatDto,
    nullable: true,
    description: 'Every week on these days; empty - one session',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => GroupSessionRepeatDto)
  repeat?: GroupSessionRepeatDto | null;
}
