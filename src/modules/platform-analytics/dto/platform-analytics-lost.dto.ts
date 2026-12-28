import { ApiProperty } from '@nestjs/swagger';
import { PlatformLeaveReason } from '@prisma/client';
import { PlatformBusinessDto } from '../../platform-businesses/dto/platform-business.dto.js';
import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import { AnalyticsLoss } from '../enums/analytics-loss.enum.js';
import { AnalyticsLossFact } from '../interfaces/analytics-loss-fact.interface.js';

export class PlatformAnalyticsLostDto {
  @ApiProperty({ type: () => PlatformBusinessDto })
  business: PlatformBusinessDto;

  @ApiProperty({ enum: AnalyticsLoss, enumName: 'AnalyticsLoss' })
  loss: AnalyticsLoss;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description:
      '14 days after the end, or the mark «Не продлевает» if it came earlier',
  })
  lostAt: Date;

  @ApiProperty({
    enum: PlatformLeaveReason,
    enumName: 'PlatformLeaveReason',
    nullable: true,
    description: 'Null: the administrator did not name it',
  })
  reason: PlatformLeaveReason | null;

  @ApiProperty({ type: String, nullable: true })
  note: string | null;

  static fromFact({
    business,
    loss,
    lostAt,
  }: AnalyticsLossFact & {
    business: PlatformBusinessRow;
  }): PlatformAnalyticsLostDto {
    return Object.assign(new PlatformAnalyticsLostDto(), {
      business: PlatformBusinessDto.fromRow(business),
      loss,
      lostAt,
      reason: business.profile?.notRenewReason ?? null,
      note: business.profile?.notRenewNote ?? null,
    });
  }
}
