import { ApiProperty } from '@nestjs/swagger';
import { TotalsReport } from '../interfaces/totals-report.interface.js';
import { LocationTotalsDto } from './location-totals.dto.js';
import { ReportTotalsDto } from './report-totals.dto.js';
import { WaitingReviewsDto } from './waiting-reviews.dto.js';

export class TotalsReportDto {
  @ApiProperty({ format: 'date' })
  from: string;

  @ApiProperty({ format: 'date', description: 'Included' })
  to: string;

  @ApiProperty({
    type: () => ReportTotalsDto,
    nullable: true,
    description: 'Null: the locations have different currencies',
  })
  total: ReportTotalsDto | null;

  @ApiProperty({
    type: () => LocationTotalsDto,
    isArray: true,
    description: 'Where the person sees the revenue',
  })
  locations: LocationTotalsDto[];

  @ApiProperty({
    type: () => WaitingReviewsDto,
    isArray: true,
    description: 'Reviews without an answer the person may answer',
  })
  reviews: WaitingReviewsDto[];

  static from({
    range,
    total,
    locations,
    reviews,
  }: TotalsReport): TotalsReportDto {
    return {
      ...range,
      total: total && ReportTotalsDto.of(total),
      locations: locations.map(({ id, name, ...totals }) => ({
        id,
        name,
        totals: ReportTotalsDto.of(totals),
      })),
      reviews,
    };
  }
}
