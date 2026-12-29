import { ApiPropertyOptional } from '@nestjs/swagger';
import { TeamBookingDraftStep } from '@prisma/client';
import {
  Equals,
  IsEnum,
  IsInt,
  IsOptional,
  IsPositive,
  IsUUID,
  Matches,
  ValidateIf,
} from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';

/** One pressed button: exactly one answer, `time` may come with its `day`. */
export class ChangeBookingDraftDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  clientId?: string;

  @ApiPropertyOptional({
    enum: [true],
    description: '«Новый клиент», with the name that was looked for',
  })
  @IsOptional()
  @Equals(true)
  newClient?: true;

  @ApiPropertyOptional({ enum: [true], description: '«Без клиента»' })
  @IsOptional()
  @Equals(true)
  anonymous?: true;

  @ApiPropertyOptional({
    enum: [true],
    description:
      '«Как в прошлый раз»: the services and the master of the last visit',
  })
  @IsOptional()
  @Equals(true)
  lastVisit?: true;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'On the step ADD_SERVICE it is added, otherwise it takes the place of the chosen ones',
  })
  @IsOptional()
  @IsUUID()
  serviceId?: string;

  @ApiPropertyOptional({ example: 90 })
  @IsOptional()
  @IsInt()
  @IsPositive()
  durationMinutes?: number;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Null: whoever is free',
  })
  @ValidateIf((dto: ChangeBookingDraftDto) => dto.staffId != null)
  @IsUUID()
  staffId?: string | null;

  @ApiPropertyOptional({ example: '2026-12-05' })
  @IsOptional()
  @IsCalendarDate()
  day?: string;

  @ApiPropertyOptional({ example: '14:00' })
  @IsOptional()
  @Matches(regularExpressions.time)
  time?: string;

  @ApiPropertyOptional({
    enum: TeamBookingDraftStep,
    enumName: 'TeamBookingDraftStep',
    description: 'Go back to a step; CHECK closes it without an answer',
  })
  @IsOptional()
  @IsEnum(TeamBookingDraftStep)
  step?: TeamBookingDraftStep;

  @ApiPropertyOptional({ enum: [true], description: '«Сначала услуга»' })
  @IsOptional()
  @Equals(true)
  serviceFirst?: true;
}
