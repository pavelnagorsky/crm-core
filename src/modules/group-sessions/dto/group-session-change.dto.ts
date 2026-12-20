import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsEnum,
  IsInt,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { GROUP_SESSION_SEATS_MAX } from '../constants/group-sessions.constants.js';
import { GroupSessionScope } from '../enums/group-session-scope.enum.js';
import { SessionChange } from '../interfaces/session-change.interface.js';

/** An edit of a session, saved or previewed; an absent field stays as it is. */
export class GroupSessionChangeDto {
  @ApiProperty({
    enum: GroupSessionScope,
    enumName: 'GroupSessionScope',
    description:
      'FOLLOWING takes this session and the later ones of its series',
  })
  @IsEnum(GroupSessionScope)
  scope: GroupSessionScope;

  @ApiPropertyOptional({
    type: String,
    example: '19:30',
    description:
      'New start, HH:mm in the time zone of the location; the day is kept',
  })
  @IsOptional()
  @Matches(regularExpressions.time)
  startTime?: string;

  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: 1440 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1440)
  durationMinutes?: number;

  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiPropertyOptional({
    type: Number,
    minimum: 1,
    maximum: GROUP_SESSION_SEATS_MAX,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(GROUP_SESSION_SEATS_MAX)
  seats?: number;

  @ApiPropertyOptional({
    type: [Number],
    description:
      'FOLLOWING only. Weekdays, 1 = Monday ... 7 = Sunday: sessions on other days are cancelled, the new days get sessions',
  })
  @IsOptional()
  // One value of a query string comes without an array.
  @Transform(({ value }: { value: unknown }) =>
    value === undefined ? undefined : [value].flat().map(Number),
  )
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  weekdays?: number[];

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    nullable: true,
    description:
      'FOLLOWING only. The last day, inclusive; null (an empty string in a query) - no end date',
  })
  @Transform(({ value }: { value: unknown }) => (value === '' ? null : value))
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsCalendarDate()
  endsOn?: string | null;

  toChange(): SessionChange {
    const {
      startTime,
      scope,
      durationMinutes,
      staffId,
      seats,
      weekdays,
      endsOn,
    } = this;
    return {
      scope,
      startMinute:
        startTime === undefined
          ? undefined
          : TimeUtils.hhmmToMinutes(startTime),
      durationMinutes,
      staffId,
      seats,
      weekdays,
      endsOn,
    };
  }
}
