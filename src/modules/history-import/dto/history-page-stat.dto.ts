import { ApiProperty } from '@nestjs/swagger';
import { IsDateString, IsEnum, IsInt, IsUUID, Max, Min } from 'class-validator';
import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';

const COUNT_MAX = 100_000;

/** What happened on a booking page in one hour, from one source. */
export class HistoryPageStatDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  locationId: string;

  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  bookingPageId: string;

  @ApiProperty({ type: String, format: 'date-time', description: 'Any moment of the hour' })
  @IsDateString()
  hour: string;

  @ApiProperty({ enum: TrafficSource, enumName: 'TrafficSource' })
  @IsEnum(TrafficSource)
  source: TrafficSource;

  @ApiProperty({ type: Number })
  @IsInt()
  @Min(0)
  @Max(COUNT_MAX)
  views: number;

  @ApiProperty({ type: Number })
  @IsInt()
  @Min(0)
  @Max(COUNT_MAX)
  serviceSelects: number;

  @ApiProperty({ type: Number })
  @IsInt()
  @Min(0)
  @Max(COUNT_MAX)
  slotSelects: number;

  @ApiProperty({ type: Number })
  @IsInt()
  @Min(0)
  @Max(COUNT_MAX)
  formOpens: number;
}
