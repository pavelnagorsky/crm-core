import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { MailingFutureBookingFilter } from '../enums/mailing-future-booking-filter.enum.js';

const LIST_MAX = 200;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Who a one-off mailing goes to (docs/mailings-api.md, section 3.6). */
export class MailingCampaignFiltersDto {
  @ApiProperty({ type: [String], description: 'Location of the last visit; empty - all' })
  @IsArray()
  @ArrayMaxSize(LIST_MAX)
  @IsUUID('all', { each: true })
  locationIds: string[];

  @ApiProperty({ type: [String], description: 'Had a completed visit with one of them' })
  @IsArray()
  @ArrayMaxSize(LIST_MAX)
  @IsUUID('all', { each: true })
  staffIds: string[];

  @ApiProperty({ type: [String], description: 'Had a completed visit with one of them' })
  @IsArray()
  @ArrayMaxSize(LIST_MAX)
  @IsUUID('all', { each: true })
  serviceIds: string[];

  @ApiProperty({ type: String, nullable: true, example: '2026-09-01', description: 'The day of the last visit in the zone of its location, from' })
  @IsOptional()
  @Matches(DAY)
  lastVisitFrom: string | null;

  @ApiProperty({ type: String, nullable: true, example: '2026-09-30' })
  @IsOptional()
  @Matches(DAY)
  lastVisitTo: string | null;

  @ApiProperty({ enum: MailingFutureBookingFilter, enumName: 'MailingFutureBookingFilter' })
  @IsEnum(MailingFutureBookingFilter)
  futureBooking: MailingFutureBookingFilter;

  @ApiProperty({ type: Number, nullable: true, minimum: 1, maximum: 12 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  birthMonth: number | null;

  @ApiProperty({ type: [String], description: 'Bonus program levels; a client without a level is on the first one' })
  @IsArray()
  @ArrayMaxSize(LIST_MAX)
  @IsUUID('all', { each: true })
  levelIds: string[];

  @ApiProperty({ type: Boolean, description: 'Bonuses burn in the next 30 days' })
  @IsBoolean()
  bonusesExpiring: boolean;

  @ApiProperty({ type: Boolean, description: 'An active abonement with 1 visit left or ending in 14 days or less' })
  @IsBoolean()
  abonementEnding: boolean;
}
